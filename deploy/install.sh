#!/usr/bin/env bash
# Install or update the importer on a server. Safe to run again: cd /opt/importer && git pull && bash deploy/install.sh
set -euo pipefail
cd "$(dirname "$0")/.."
if [ ! -f .env ]; then
  IP=$(curl -fsS http://169.254.169.254/metadata/v1/interfaces/public/0/ipv4/address 2>/dev/null || curl -fsS https://api.ipify.org)
  cat > .env <<ENV
POSTGRES_PASSWORD=$(openssl rand -hex 24)
# Change to your own domain (e.g. importer.yourcompany.co.uk) once its DNS A record points here, then re-run this script.
SITE_ADDRESS=${IP//./-}.sslip.io
# 1 = accept the fake Ofcom drama phone numbers used in the sample data. Set to 0 before using real customer data.
TEST_MODE=1
ENV
  chmod 600 .env
fi
docker compose -f docker-compose.yml -f deploy/docker-compose.server.yml up -d --build --remove-orphans
docker image prune -f >/dev/null
# daily clean-up of finished projects' files
echo "17 3 * * * root cd $(pwd) && docker compose exec -T api python -m api.scripts.cleanup >> /var/log/importer-cleanup.log 2>&1" > /etc/cron.d/importer-cleanup
. ./.env
echo "Importer is starting at https://${SITE_ADDRESS}"
echo "Create a login with: bash deploy/create-login.sh you@yourcompany.co.uk"
