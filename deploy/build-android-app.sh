#!/usr/bin/env bash
# Builds the Android phone app in Expo's cloud (EAS Build) and puts it on the website's "Phone app" page.
# Run on the server from /opt/importer:  bash deploy/build-android-app.sh
# If a build finished but wasn't published (e.g. the console closed while waiting), publish it without
# building again:                          bash deploy/build-android-app.sh --publish-latest
# or, with the build's download link from expo.dev (needs no Expo token):
#                                          bash deploy/build-android-app.sh --from-url https://expo.dev/artifacts/eas/….apk 1.0.1
# Send a JavaScript-only fix straight to installed phones, no new download (after --setup-updates, once):
#                                          bash deploy/build-android-app.sh --update "Fix the review counts"
# One-time: switch on those updates (Expo's own update:configure), then build once more:
#                                          bash deploy/build-android-app.sh --setup-updates
# Needs the Expo account that owns the project in mobile/app.json (extra.eas.projectId):
# create an access token at https://expo.dev/settings/access-tokens. You're asked whether to keep it on this
# server (in .expo-token, readable by root only) so later runs don't ask; delete that file to forget it.
# The very first build had to create the signing key interactively; Expo keeps it, so builds now ask nothing.
set -euo pipefail
cd "$(dirname "$0")/.."
COMPOSE="docker compose -f docker-compose.yml -f deploy/docker-compose.server.yml"

publish() {  # $1 = .apk download link, $2 = version
  WORK=$(mktemp -d)
  trap 'rm -rf "$WORK"' EXIT
  echo "Downloading version $2…"
  curl -fsSL "$1" -o "$WORK/data-importer.apk"
  # an APK is a zip file: refuse anything else (a login page, an error message…)
  if [ "$(head -c 2 "$WORK/data-importer.apk")" != "PK" ]; then echo "That link didn't give an Android app file."; exit 1; fi
  SHA=$(sha256sum "$WORK/data-importer.apk" | cut -d' ' -f1)   # shown on the download page, to check the file
  printf '{"version": "%s", "built_at": "%s", "sha256": "%s"}\n' "$2" "$(date -u +%FT%TZ)" "$SHA" > "$WORK/android.json"
  $COMPOSE exec -T api mkdir -p /data/phone-app
  $COMPOSE cp "$WORK/data-importer.apk" api:/data/phone-app/data-importer.apk.new
  $COMPOSE cp "$WORK/android.json" api:/data/phone-app/android.json
  $COMPOSE exec -T api mv /data/phone-app/data-importer.apk.new /data/phone-app/data-importer.apk
  echo "Done: version $2 ($(du -h "$WORK/data-importer.apk" | cut -f1)) is on the website's Phone app page."
}

if [ "${1:-}" = "--from-url" ]; then
  case "${2:-}" in https://expo.dev/artifacts/*.apk) ;; *) echo "Give the .apk link from expo.dev, then the version."; exit 1;; esac
  publish "$2" "${3:-$(python3 -c "import json; print(json.load(open('mobile/app.json'))['expo']['version'])")}"
  exit 0
fi

if [ -z "${EXPO_TOKEN:-}" ] && [ -f .expo-token ]; then EXPO_TOKEN=$(cat .expo-token); fi
if [ -z "${EXPO_TOKEN:-}" ]; then
  read -rsp "Paste your Expo access token (it won't show on screen), then press Enter: " EXPO_TOKEN; echo
  read -rp "Keep it on this server so you aren't asked again? (y/N) " KEEP
  if [ "${KEEP,,}" = "y" ]; then (umask 077; printf '%s' "$EXPO_TOKEN" > .expo-token); echo "Kept in $(pwd)/.expo-token."; fi
fi
export EXPO_TOKEN

eas() {  # runs eas-cli in a throwaway Node container, in the real mobile/ folder (changes stay in the checkout)
  docker run --rm -it -e EXPO_TOKEN -e EAS_NO_VCS=1 -v "$(pwd)/mobile:/app" -w /app node:22 bash -c "
    set -e; npm ci --no-audit --no-fund --loglevel=error; $1"
}

if [ "${1:-}" = "--setup-updates" ]; then
  echo "Switching on updates for the phone app (Expo's update:configure)…"
  eas 'npx expo install expo-updates && npx -y eas-cli@latest update:configure --platform android --non-interactive'
  git diff -- mobile > updates-setup.patch
  echo "Done. What changed is in $(pwd)/updates-setup.patch – it needs committing, and a new build (run this script with no options)."
  exit 0
fi

if [ "${1:-}" = "--update" ]; then
  MSG="${2:-}"
  if [ -z "$MSG" ]; then echo 'Say what the update changes, e.g.: --update "Fix the review counts"'; exit 1; fi
  if ! grep -q '"expo-updates"' mobile/package.json; then echo "Updates aren't switched on yet: run with --setup-updates first."; exit 1; fi
  echo "Sending the update to phones on the preview channel…"
  # the message goes in as an environment variable, so quotes in it can't break the command
  docker run --rm -it -e EXPO_TOKEN -e EAS_NO_VCS=1 -e MSG="$MSG" -v "$(pwd)/mobile:/app" -w /app node:22 bash -c '
    set -e; npm ci --no-audit --no-fund --loglevel=error
    npx -y eas-cli@latest update --channel preview --environment preview --platform android --message "$MSG" --non-interactive'
  echo "Sent. Phones pick it up the next time the app is fully closed and opened (sometimes twice)."
  exit 0
fi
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
  npx -y eas-cli@latest build:list --platform android --status finished --limit 20 --json --non-interactive > /app/latest-build.json'

# eas-cli can print warnings before the JSON, so read from the line where it starts
read -r URL APPVER < <(python3 - "$WORK/app/latest-build.json" <<'PY'
import json, re, sys
text = open(sys.argv[1]).read()
m = re.search(r"^\[", text, re.M)          # the JSON starts on a line of its own
# only builds made for people to install (not the emulator test builds)
b = [x for x in (json.loads(text[m.start():]) if m else []) if x.get("buildProfile", "preview") == "preview"]
print(b[0]["artifacts"]["buildUrl"], b[0].get("appVersion") or "") if b else print("")
PY
)
if [ -z "${URL:-}" ]; then echo "There's no finished Android build on Expo yet – check expo.dev and try again once it's done."; exit 1; fi
rm -rf "$WORK"; trap - EXIT
publish "$URL" "${APPVER:-$VERSION}"
