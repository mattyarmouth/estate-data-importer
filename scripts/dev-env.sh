export DATABASE_URL=postgresql+psycopg://postgres@localhost:5432/importer
export DATA_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/data
export STATIC_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/web/dist
export COOKIE_SECURE=false
export IMPORTER_ALLOW_TEST_PHONE_RANGES=1
