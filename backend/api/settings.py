import os
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]

DATABASE_URL = os.environ.get("DATABASE_URL", "postgresql+psycopg://postgres@localhost:5432/importer")
DATA_DIR = Path(os.environ.get("DATA_DIR", REPO_ROOT / "data"))
STATIC_DIR = Path(os.environ.get("STATIC_DIR", REPO_ROOT / "web" / "dist"))
COOKIE_SECURE = os.environ.get("COOKIE_SECURE", "true").lower() in {"1", "true", "yes"}
SESSION_HOURS = int(os.environ.get("SESSION_HOURS", "8"))
MAX_UPLOAD_BYTES = int(os.environ.get("MAX_UPLOAD_BYTES", str(200 * 1024 ** 2)))  # keep below the proxy limit
LOGIN_MAX_ATTEMPTS = int(os.environ.get("LOGIN_MAX_ATTEMPTS", "5"))  # wrong passwords per account
LOGIN_MAX_ATTEMPTS_PER_IP = int(os.environ.get("LOGIN_MAX_ATTEMPTS_PER_IP", "20"))  # wrong passwords from one address
# Addresses allowed to tell us the visitor's real IP (X-Forwarded-For). "*" is only safe when the app can't be
# reached except through the proxy, as on the single-server setup (Caddy replaces any client-sent header).
TRUSTED_PROXIES = os.environ.get("TRUSTED_PROXIES", "127.0.0.1")
LOGIN_WINDOW_MINUTES = int(os.environ.get("LOGIN_WINDOW_MINUTES", "15"))
RETENTION_DAYS = int(os.environ.get("RETENTION_DAYS", "30"))
JOB_STALE_SECONDS = int(os.environ.get("JOB_STALE_SECONDS", "30"))
JOB_MAX_ATTEMPTS = int(os.environ.get("JOB_MAX_ATTEMPTS", "3"))
CSRF_HEADER = "x-requested-with"
CSRF_VALUE = "importer"
ALLOWED_EXTENSIONS = {".csv", ".tsv", ".txt", ".xlsx", ".xlsm"}
