"""Course materials for retrieval (RAG): text extraction, chunking and similarity search.

A material is split into sections first (PDF pages, Markdown headings), so every chunk can cite
where it came from ("p.3", "§2"). Each section is cut into chunks of about 800 characters with
100 characters of overlap. Vectors are stored as JSON in MySQL; with a few files per course,
cosine similarity in Python is fast enough.
"""

import io
import math
import re
from dataclasses import dataclass
from pathlib import PurePath

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ai import ModelProvider
from app.models import Material, MaterialChunk

CHUNK_SIZE = 800
CHUNK_OVERLAP = 100
MAX_FILE_BYTES = 5 * 1024 * 1024
MAX_MATERIALS_PER_COURSE = 10
# About 320,000 characters. Bounds the embedding cost of one upload.
MAX_CHUNKS_PER_MATERIAL = 400
MAX_PDF_PAGES = 300

# Extension -> the content type we store. Anything else is refused.
ALLOWED_TYPES = {
    ".pdf": "application/pdf",
    ".md": "text/markdown",
    ".markdown": "text/markdown",
    ".txt": "text/plain",
}


class MaterialError(ValueError):
    """The file cannot be used. The message is shown to the instructor."""


@dataclass
class Section:
    locator: str | None  # "p.3", "§2", or None for a plain text file
    text: str


def content_type_for(filename: str) -> str:
    suffix = PurePath(filename).suffix.lower()
    if suffix not in ALLOWED_TYPES:
        raise MaterialError("Upload a PDF, Markdown (.md) or text (.txt) file.")
    return ALLOWED_TYPES[suffix]


def _clean(text: str) -> str:
    text = text.replace("\r\n", "\n").replace("\x00", "")
    text = re.sub(r"[ \t]+", " ", text)
    return re.sub(r"\n{3,}", "\n\n", text).strip()


def _pdf_sections(data: bytes) -> list[Section]:
    if not data.startswith(b"%PDF"):
        raise MaterialError("This file is not a PDF.")
    from pypdf import PdfReader
    from pypdf.errors import PdfReadError

    try:
        reader = PdfReader(io.BytesIO(data))
        if reader.is_encrypted:
            raise MaterialError("This PDF is password-protected. Upload a copy without a password.")
        if len(reader.pages) > MAX_PDF_PAGES:
            raise MaterialError(f"This PDF has more than {MAX_PDF_PAGES} pages. Split it into parts.")
        pages = [page.extract_text() or "" for page in reader.pages]
    except PdfReadError as error:
        raise MaterialError("This PDF could not be read.") from error
    return [Section(f"p.{i}", _clean(t)) for i, t in enumerate(pages, start=1) if _clean(t)]


_HEADING = re.compile(r"^#{1,6}\s", re.MULTILINE)


def _markdown_sections(text: str) -> list[Section]:
    starts = [m.start() for m in _HEADING.finditer(text)]
    if not starts or starts[0] != 0:
        starts.insert(0, 0)
    parts = [_clean(text[a:b]) for a, b in zip(starts, [*starts[1:], len(text)], strict=True)]
    parts = [p for p in parts if p]
    return [Section(f"§{i}", p) for i, p in enumerate(parts, start=1)]


def extract_sections(filename: str, data: bytes) -> list[Section]:
    """The file's text, split where a citation can point. Raises MaterialError."""
    content_type = content_type_for(filename)
    if content_type == "application/pdf":
        sections = _pdf_sections(data)
    else:
        try:
            text = data.decode("utf-8-sig")
        except UnicodeDecodeError as error:
            raise MaterialError("This text file is not UTF-8. Save it as UTF-8 and try again.") from error
        if content_type == "text/markdown":
            sections = _markdown_sections(text)
        else:
            sections = [Section(None, _clean(text))] if _clean(text) else []
    if not sections:
        raise MaterialError("No text was found in this file. A scanned PDF needs text recognition first.")
    return sections


def chunk_text(text: str, size: int = CHUNK_SIZE, overlap: int = CHUNK_OVERLAP) -> list[str]:
    """Cuts text into pieces of at most `size` characters, at a space or line break if possible."""
    chunks: list[str] = []
    start = 0
    while start < len(text):
        end = min(start + size, len(text))
        if end < len(text):
            cut = max(text.rfind(" ", start + size // 2, end), text.rfind("\n", start + size // 2, end))
            if cut > start:
                end = cut
        piece = text[start:end].strip()
        if piece:
            chunks.append(piece)
        if end >= len(text):
            break
        start = max(end - overlap, start + 1)
    return chunks


def build_chunks(sections: list[Section]) -> list[tuple[str | None, str]]:
    chunks = [(s.locator, piece) for s in sections for piece in chunk_text(s.text)]
    if len(chunks) > MAX_CHUNKS_PER_MATERIAL:
        raise MaterialError(
            "This file has too much text (more than about 300,000 characters). Upload the parts "
            "students need, for example one file per week."
        )
    return chunks


def cosine(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b, strict=False))
    norm = math.sqrt(sum(x * x for x in a)) * math.sqrt(sum(y * y for y in b))
    return dot / norm if norm else 0.0


@dataclass
class Retrieved:
    chunk: MaterialChunk
    material: Material
    score: float


def retrieve(db: Session, model: ModelProvider, course_id: int, query: str, k: int = 4) -> list[Retrieved]:
    """The top `k` chunks of the course's materials for `query`, best first."""
    rows = db.execute(
        select(MaterialChunk, Material)
        .join(Material, MaterialChunk.material_id == Material.id)
        .where(Material.course_id == course_id, MaterialChunk.embedding.is_not(None))
    ).all()
    if not rows or not query.strip():
        return []
    [query_vector] = model.embed([query], "query")
    scored = [Retrieved(c, m, cosine(query_vector, c.embedding or [])) for c, m in rows]
    scored.sort(key=lambda r: r.score, reverse=True)
    return scored[:k]
