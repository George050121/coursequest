"""Records the student demo video (src/demo/) to public/demo/, in light and dark.

The storyboard draws any moment of the demo from a time t, so this script sets t once per frame,
takes a screenshot and joins the frames with ffmpeg. Every frame is exact, and the same script
gives the same video. Record again after changing src/demo/script.ts or the storyboard.

Needs: Python 3 with Playwright (pip install playwright), Google Chrome, and ffmpeg.

    npm run dev                          # in frontend/, then in another terminal:
    python3 scripts/record-demo.py       # or: record-demo.py http://127.0.0.1:5173
"""

import pathlib
import shutil
import subprocess
import sys
import tempfile

from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:5173'
OUT = pathlib.Path(__file__).resolve().parent.parent / 'public' / 'demo'
FPS = 24
SCALE = 2  # 640 x 480 drawn at twice the size: sharp when shown at about 600 px on a 2x screen
POSTER_AT = 5.0  # the poster is the first step, done: shown until the video plays


def record(browser, scheme: str, frames: pathlib.Path) -> None:
    ctx = browser.new_context(viewport={'width': 640, 'height': 480}, device_scale_factor=SCALE, color_scheme=scheme)
    page = ctx.new_page()
    page.goto(f'{BASE}/demo.html')
    page.wait_for_function('window.demo !== undefined')
    page.evaluate('document.fonts.ready.then(() => true)')
    length = page.evaluate('window.demo.length')
    count = round(length * FPS)
    root = page.locator('#root')
    last_html, last_file = None, None
    for i in range(count):
        page.evaluate(f'window.demo.seek({i / FPS})')
        html = root.inner_html()
        file = frames / f'{i:05d}.png'
        if html == last_html:
            shutil.copyfile(last_file, file)  # nothing moved: the same picture, without a screenshot
        else:
            page.screenshot(path=str(file))
            last_html, last_file = html, file
    page.evaluate(f'window.demo.seek({POSTER_AT})')
    page.screenshot(path=str(frames / 'poster.png'))
    ctx.close()
    print(f'{scheme}: {count} frames, {length} s')


def encode(frames: pathlib.Path, scheme: str) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    video, poster = OUT / f'student-{scheme}.mp4', OUT / f'student-{scheme}.jpg'
    subprocess.run(
        ['ffmpeg', '-y', '-loglevel', 'error', '-framerate', str(FPS), '-i', str(frames / '%05d.png'),
         '-c:v', 'libx264', '-preset', 'slow', '-tune', 'animation', '-crf', '26', '-pix_fmt', 'yuv420p',
         '-movflags', '+faststart', '-an', str(video)],
        check=True,
    )
    subprocess.run(
        ['ffmpeg', '-y', '-loglevel', 'error', '-i', str(frames / 'poster.png'), '-q:v', '4', str(poster)],
        check=True,
    )
    print(f'{video.name}: {video.stat().st_size // 1024} KB, {poster.name}: {poster.stat().st_size // 1024} KB')


with sync_playwright() as p:
    browser = p.chromium.launch(channel='chrome')
    for scheme in ('light', 'dark'):
        with tempfile.TemporaryDirectory() as tmp:
            record(browser, scheme, pathlib.Path(tmp))
            encode(pathlib.Path(tmp), scheme)
    browser.close()
