import datetime as dt

from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from . import settings

engine = create_engine(settings.DATABASE_URL, pool_pre_ping=True, future=True)
SessionLocal = sessionmaker(bind=engine, expire_on_commit=False, future=True)


class Base(DeclarativeBase):
    pass


def utcnow() -> dt.datetime:
    return dt.datetime.now(dt.UTC)


# Small additive migrations for databases created by an earlier version (safe to run every start).
MIGRATIONS = [
    "ALTER TABLE issues ADD COLUMN IF NOT EXISTS context JSON",
    "ALTER TABLE decisions ADD COLUMN IF NOT EXISTS source VARCHAR(10) DEFAULT 'person'",
    "ALTER TABLE decisions ADD COLUMN IF NOT EXISTS reason TEXT",
    "ALTER TABLE ai_suggestions ADD COLUMN IF NOT EXISTS fallback BOOLEAN DEFAULT false",
]


def init_db():
    from sqlalchemy import text

    from . import models  # noqa: F401
    Base.metadata.create_all(engine)
    if engine.dialect.name == "postgresql":
        with engine.begin() as conn:
            for sql in MIGRATIONS:
                conn.execute(text(sql))


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
