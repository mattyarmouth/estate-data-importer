# Data Importer – phone app

The same importer as the website, as an iPhone and Android app (Expo / React Native). It talks to the same
server, with the same sign-ins, projects and decisions – start a file on your laptop and finish the review
on your phone, or the other way round.

What it does: sign in · onboardings and projects · upload a CSV or Excel file (from Files, iCloud Drive,
Google Drive or an email attachment) · match columns · answer the date questions · review every problem
with the contact's details, our suggestion and the AI's · "Sort it for me" with the AI overview and undo ·
review all / search / select several · create the import files and share them (save to Files, email,
AirDrop) · find a record · mark a project as finished.

## Try it on your phone (no build needed)

1. Install **Expo Go** from the App Store or Google Play.
2. On a computer with Node 22: `cd mobile && npm install && npx expo start --tunnel`
3. Scan the QR code with the iPhone camera (or from inside Expo Go on Android).
4. Sign in with your importer email and password. It uses the live server
   (`extra.apiUrl` in `app.json`); "Use a different server" on the sign-in screen points it elsewhere.

## Install it like a normal app

Builds run in Expo's cloud – no Xcode or Android Studio needed. You need a free Expo account
(`npx eas-cli@latest login`).

- **Android test build (an .apk you can install from a link):** `npx eas-cli@latest build -p android --profile preview`
- **iPhone test build:** needs an Apple Developer account (£79/year). Register your phone with
  `npx eas-cli@latest device:create`, then `npx eas-cli@latest build -p ios --profile preview`.
- **App Store / Google Play:** `--profile production`, then `npx eas-cli@latest submit`.
- **Updates without a rebuild:** `npx eas-cli@latest update` pushes new JavaScript to installed apps.

## Developing

```bash
npm install
npx expo start          # dev server (press i / a for simulators, w for the browser)
npm run typecheck       # TypeScript
npx expo lint           # ESLint
npm test                # Jest unit tests
```

To try the app in a browser against a local server: start the backend on port 8000, then
`npm run export:web && node scripts/preview.mjs` and open http://localhost:8081 – choose
"Use a different server" and enter `http://localhost:8081`.

Install Expo packages with `npx expo install <package>` so the versions match the SDK.

## How it signs in

The website uses a session cookie. The app asks the server for the same kind of session token
(`POST /api/auth/login` with `"app": true`) and keeps it in the phone's keychain / keystore
(`expo-secure-store`), sending it as `Authorization: Bearer …`. Signing out ends the session on the server.
Downloads use the same token and are handed to the share sheet; nothing is kept on the phone afterwards
except in its temporary cache.
