import datetime as dt

from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from . import settings

engine = create_engine(settings.DATABASE_URL, pool_pre_ping=True, future=True)
SessionLocal = sessionmaker(bind=engine, expire_on_commit=False, future=True)


class Base(DeclarativeBase):
    pass


def get_or_fail[T](db: Session, model: type[T], ident: object) -> T:
    """For rows that must exist (they were just read, or are referenced by a foreign key)."""
    obj = db.get(model, ident)
    if obj is None:
        raise LookupError(f"{model.__name__} {ident} is missing")
    return obj


def utcnow() -> dt.datetime:
    return dt.datetime.now(dt.UTC)


# Small additive migrations for databases created by an earlier version (safe to run every start).
MIGRATIONS = [
    "ALTER TABLE issues ADD COLUMN IF NOT EXISTS context JSON",
    "ALTER TABLE decisions ADD COLUMN IF NOT EXISTS source VARCHAR(10) DEFAULT 'person'",
    "ALTER TABLE decisions ADD COLUMN IF NOT EXISTS reason TEXT",
    "ALTER TABLE ai_suggestions ADD COLUMN IF NOT EXISTS fallback BOOLEAN DEFAULT false",
    "ALTER TABLE sessions ADD COLUMN IF NOT EXISTS kind VARCHAR(10) DEFAULT 'browser'",
    "ALTER TABLE sessions ADD COLUMN IF NOT EXISTS device_name VARCHAR(100)",
    "ALTER TABLE sessions ADD COLUMN IF NOT EXISTS last_used_at TIMESTAMPTZ",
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
