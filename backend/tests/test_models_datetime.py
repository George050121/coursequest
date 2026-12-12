"""Timestamp columns (COU-42): MySQL keeps microseconds, so rows in the same second do not tie."""

from sqlalchemy.dialects import mysql, sqlite

import app.models  # noqa: F401  (registers every table on Base.metadata)
from app.db import Base
from app.models import UTCDateTime


def test_mysql_keeps_microseconds():
    # Plain MySQL DATETIME is DATETIME(0) and rounds a stored timestamp to the whole second.
    assert str(UTCDateTime().compile(dialect=mysql.dialect())) == "DATETIME(6)"


def test_sqlite_keeps_the_plain_type():
    assert str(UTCDateTime().compile(dialect=sqlite.dialect())) == "DATETIME"


def test_every_timestamp_column_uses_the_utc_type():
    stamps = sorted(
        (table.name, column.name)
        for table in Base.metadata.tables.values()
        for column in table.columns
        if isinstance(column.type, UTCDateTime)
    )
    assert stamps == sorted(
        [
            ("attempts", "created_at"),
            ("attempts", "submitted_at"),
            ("courses", "created_at"),
            ("enrollments", "joined_at"),
            ("flags", "created_at"),
            ("materials", "uploaded_at"),
            ("overrides", "created_at"),
            ("reviews", "created_at"),
            ("users", "created_at"),
        ]
    )
