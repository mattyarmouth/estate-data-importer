#!/usr/bin/env bash
# Starts a clean API + worker for end-to-end tests against its own database.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
export DATABASE_URL="${E2E_DATABASE_URL:-postgresql+psycopg://postgres@localhost:5432/importer_e2e}"
export DATA_DIR="${E2E_DATA_DIR:-/tmp/importer-e2e-data}"
export STATIC_DIR="$ROOT/web/dist"
export COOKIE_SECURE=false
export IMPORTER_ALLOW_TEST_PHONE_RANGES=1
export IMPORTER_FAKE_AI=1   # predictable stand-in for the AI (never set on a real server)
export IMPORTER_CHUNK_SIZE=5000
export JOB_STALE_SECONDS=6
export WORKER_POLL_SECONDS=0.3
PY="${PYTHON:-$ROOT/.venv/bin/python}"
rm -rf "$DATA_DIR"
DB_NAME="${DATABASE_URL##*/}"
psql -h localhost -U postgres -q -c "DROP DATABASE IF EXISTS $DB_NAME WITH (FORCE)" -c "CREATE DATABASE $DB_NAME"
cd "$ROOT/backend"
"$PY" -m api.scripts.create_user onboarding@example.com "correct horse battery" >/dev/null
# the worker is restarted by the crash-recovery test, so it runs from a small supervisor-free script
"$PY" -m api.worker > /tmp/importer-e2e-worker.log 2>&1 &
echo $! > /tmp/importer-e2e-worker.pid
trap 'kill $(cat /tmp/importer-e2e-worker.pid) 2>/dev/null || true' EXIT
exec "$PY" -m uvicorn api.main:app --port "${E2E_PORT:-8010}"
