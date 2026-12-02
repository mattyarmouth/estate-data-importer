#!/usr/bin/env bash
# Local development: API on :8000, worker, and the Vite dev server on :5173 (proxying /api).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
source "$ROOT/scripts/dev-env.sh"
source "$ROOT/.venv/bin/activate"
cd "$ROOT/backend"
python -m api.worker & WORKER=$!
python -m uvicorn api.main:app --reload --port 8000 & API=$!
trap 'kill $WORKER $API' EXIT
cd "$ROOT/web" && npm run dev
