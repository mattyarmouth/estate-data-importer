import os
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]

DATABASE_URL = os.environ.get("DATABASE_URL", "postgresql+psycopg://postgres@localhost:5432/importer")
DATA_DIR = Path(os.environ.get("DATA_DIR", REPO_ROOT / "data"))
STATIC_DIR = Path(os.environ.get("STATIC_DIR", REPO_ROOT / "web" / "dist"))
COOKIE_SECURE = os.environ.get("COOKIE_SECURE", "true").lower() in {"1", "true", "yes"}
SESSION_HOURS = int(os.environ.get("SESSION_HOURS", "8"))
MAX_UPLOAD_BYTES = int(os.environ.get("MAX_UPLOAD_BYTES", str(2 * 1024 ** 3)))
LOGIN_MAX_ATTEMPTS = int(os.environ.get("LOGIN_MAX_ATTEMPTS", "5"))
LOGIN_WINDOW_MINUTES = int(os.environ.get("LOGIN_WINDOW_MINUTES", "15"))
RETENTION_DAYS = int(os.environ.get("RETENTION_DAYS", "30"))
JOB_STALE_SECONDS = int(os.environ.get("JOB_STALE_SECONDS", "30"))
JOB_MAX_ATTEMPTS = int(os.environ.get("JOB_MAX_ATTEMPTS", "3"))
CSRF_HEADER = "x-requested-with"
CSRF_VALUE = "importer"
ALLOWED_EXTENSIONS = {".csv", ".tsv", ".txt", ".xlsx", ".xlsm"}
