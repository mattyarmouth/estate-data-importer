#!/usr/bin/env bash
# Usage: bash deploy/create-login.sh you@yourcompany.co.uk   (you'll be asked for a password, 12+ characters)
cd "$(dirname "$0")/.."
docker compose -f docker-compose.yml -f deploy/docker-compose.server.yml exec api python -m api.scripts.create_user "$1"
