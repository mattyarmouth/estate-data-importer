#!/usr/bin/env bash
# One-time set-up for the phone app's emulator tests (mobile/.maestro, run by mobile/.eas/workflows/emulator-tests.yml):
#  1. a login just for the tests (you choose its password; it's never shown or saved in a file here),
#  2. the clearly named test project the decide-and-undo test uses,
#  3. the login saved in Expo as MAESTRO_EMAIL / MAESTRO_PASSWORD (environment "preview"; the password as a secret).
# Run on the server from /opt/importer:  bash deploy/setup-app-tests.sh [email]   (default: app-tests@dataimporter.test)
# Needs the Expo token (kept in .expo-token by build-android-app.sh, or you're asked for it).
set -euo pipefail
cd "$(dirname "$0")/.."
COMPOSE="docker compose -f docker-compose.yml -f deploy/docker-compose.server.yml"
EMAIL="${1:-app-tests@dataimporter.test}"

read -rsp "Choose a password for $EMAIL (12+ characters, it won't show): " PW; echo
read -rsp "Type it again: " PW2; echo
[ "$PW" = "$PW2" ] || { echo "Those didn't match – nothing was changed."; exit 1; }
[ ${#PW} -ge 12 ] || { echo "That's shorter than 12 characters – nothing was changed."; exit 1; }

if [ -z "${EXPO_TOKEN:-}" ] && [ -f .expo-token ]; then EXPO_TOKEN=$(cat .expo-token); fi
if [ -z "${EXPO_TOKEN:-}" ]; then read -rsp "Paste your Expo access token (it won't show): " EXPO_TOKEN; echo; fi
export EXPO_TOKEN

echo "1/3 Creating the test login…"
IMPORTER_NEW_PASSWORD="$PW" $COMPOSE exec -T -e IMPORTER_NEW_PASSWORD api python -m api.scripts.create_user "$EMAIL"

echo "2/3 Preparing the test project (the worker checks the sample file – about a minute)…"
SEED_PASSWORD="$PW" $COMPOSE exec -T -e SEED_PASSWORD api python -m api.scripts.seed_phone_tests "$EMAIL"

echo "3/3 Saving the login in Expo for the tests…"
docker run --rm -e EXPO_TOKEN -e EAS_NO_VCS=1 -e T_EMAIL="$EMAIL" -e T_PW="$PW" -v "$(pwd)/mobile:/app" -w /app node:22 bash -c '
  set -e
  npm ci --no-audit --no-fund --loglevel=error   # eas-cli reads the project from the app config
  npx -y eas-cli@latest env:set --name MAESTRO_EMAIL --value "$T_EMAIL" --environment preview --visibility plaintext --non-interactive >/dev/null
  npx -y eas-cli@latest env:set --name MAESTRO_PASSWORD --value "$T_PW" --environment preview --visibility secret --non-interactive >/dev/null'
unset PW PW2
echo "Done. The emulator tests will sign in as $EMAIL. (Its project is named 'Phone app tests (automatic – not a customer)'.)"
