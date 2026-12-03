#!/usr/bin/env bash
# Builds the Android phone app in Expo's cloud (EAS Build) and puts it on the website's "Phone app" page.
# Run on the server from /opt/importer:  bash deploy/build-android-app.sh
# Needs the Expo account that owns the project in mobile/app.json (extra.eas.projectId):
# create an access token at https://expo.dev/settings/access-tokens.
# The first build asks to create the app's signing key – answer Yes. Expo keeps it safe for later builds.
set -euo pipefail
cd "$(dirname "$0")/.."
COMPOSE="docker compose -f docker-compose.yml -f deploy/docker-compose.server.yml"

if [ -z "${EXPO_TOKEN:-}" ]; then
  read -rsp "Paste your Expo access token (it won't show on screen), then press Enter: " EXPO_TOKEN; echo
fi
export EXPO_TOKEN
VERSION=$(python3 -c "import json; print(json.load(open('mobile/app.json'))['expo']['version'])")
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
cp -r mobile "$WORK/app"

echo "Building version $VERSION in Expo's cloud – this usually takes 10 to 20 minutes…"
docker run --rm -it -e EXPO_TOKEN -e EAS_NO_VCS=1 -v "$WORK/app:/app" -w /app node:22 bash -c '
  set -e
  npm ci --no-audit --no-fund --loglevel=error
  npx -y eas-cli@latest build --platform android --profile preview --wait
  npx -y eas-cli@latest build:list --platform android --status finished --limit 1 --json --non-interactive > /app/latest-build.json'

URL=$(python3 -c "import json; print(json.load(open('$WORK/app/latest-build.json'))[0]['artifacts']['buildUrl'])")
mkdir -p "$WORK/out"
curl -fsSL "$URL" -o "$WORK/out/data-importer.apk"
printf '{"version": "%s", "built_at": "%s"}\n' "$VERSION" "$(date -u +%FT%TZ)" > "$WORK/out/android.json"
$COMPOSE exec -T api mkdir -p /data/phone-app
$COMPOSE cp "$WORK/out/data-importer.apk" api:/data/phone-app/data-importer.apk.new
$COMPOSE cp "$WORK/out/android.json" api:/data/phone-app/android.json
$COMPOSE exec -T api mv /data/phone-app/data-importer.apk.new /data/phone-app/data-importer.apk
echo "Done: version $VERSION ($(du -h "$WORK/out/data-importer.apk" | cut -f1)) is on the website's Phone app page."
