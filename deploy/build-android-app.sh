#!/usr/bin/env bash
# Builds the Android phone app in Expo's cloud (EAS Build) and puts it on the website's "Phone app" page.
# Run on the server from /opt/importer:  bash deploy/build-android-app.sh
# If a build finished but wasn't published (e.g. the console closed while waiting), publish it without
# building again:                          bash deploy/build-android-app.sh --publish-latest
# Needs the Expo account that owns the project in mobile/app.json (extra.eas.projectId):
# create an access token at https://expo.dev/settings/access-tokens.
# The very first build had to create the signing key interactively; Expo keeps it, so builds now ask nothing.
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

if [ "${1:-}" = "--publish-latest" ]; then
  echo "Fetching the latest finished Android build from Expo…"
  BUILD='true'
else
  echo "Building version $VERSION in Expo's cloud – 10 to 20 minutes, plus any wait in Expo's free queue…"
  # --non-interactive: no questions (the signing key already exists after the first build)
  BUILD='npx -y eas-cli@latest build --platform android --profile preview --wait --non-interactive'
fi
docker run --rm -it -e EXPO_TOKEN -e EAS_NO_VCS=1 -e BUILD="$BUILD" -v "$WORK/app:/app" -w /app node:22 bash -c '
  set -e
  npm ci --no-audit --no-fund --loglevel=error
  eval "$BUILD"
  npx -y eas-cli@latest build:list --platform android --status finished --limit 1 --json --non-interactive > /app/latest-build.json'

URL=$(python3 -c "import json; b=json.load(open('$WORK/app/latest-build.json')); print(b[0]['artifacts']['buildUrl'] if b else '')")
if [ -z "$URL" ]; then echo "There's no finished Android build on Expo yet – check expo.dev and try again once it's done."; exit 1; fi
VERSION=$(python3 -c "import json; b=json.load(open('$WORK/app/latest-build.json'))[0]; print(b.get('appVersion') or '$VERSION')")
mkdir -p "$WORK/out"
curl -fsSL "$URL" -o "$WORK/out/data-importer.apk"
printf '{"version": "%s", "built_at": "%s"}\n' "$VERSION" "$(date -u +%FT%TZ)" > "$WORK/out/android.json"
$COMPOSE exec -T api mkdir -p /data/phone-app
$COMPOSE cp "$WORK/out/data-importer.apk" api:/data/phone-app/data-importer.apk.new
$COMPOSE cp "$WORK/out/android.json" api:/data/phone-app/android.json
$COMPOSE exec -T api mv /data/phone-app/data-importer.apk.new /data/phone-app/data-importer.apk
echo "Done: version $VERSION ($(du -h "$WORK/out/data-importer.apk" | cut -f1)) is on the website's Phone app page."
