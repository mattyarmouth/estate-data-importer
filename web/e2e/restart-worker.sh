#!/usr/bin/env bash
# Used by the crash-recovery test: start a fresh worker with the same settings as start-stack.sh
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
export DATABASE_URL="${E2E_DATABASE_URL:-postgresql+psycopg://postgres@localhost:5432/importer_e2e}"
export DATA_DIR="${E2E_DATA_DIR:-/tmp/importer-e2e-data}"
export IMPORTER_ALLOW_TEST_PHONE_RANGES=1 IMPORTER_CHUNK_SIZE=5000 JOB_STALE_SECONDS=6 WORKER_POLL_SECONDS=0.3
cd "$ROOT/backend"
nohup "${PYTHON:-$ROOT/.venv/bin/python}" -m api.worker >> /tmp/importer-e2e-worker.log 2>&1 &
echo $! > /tmp/importer-e2e-worker.pid
