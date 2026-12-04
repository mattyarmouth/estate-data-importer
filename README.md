# Estate Data Importer — React Native + React

Turns estate agents' messy contact exports (from whatever CRM they used before) into clean, import-ready CSV files.
Built as a **React Native phone app (Expo)** and a **React web app**, sharing one Python backend and one set of TypeScript types.

**Built by [Matthew Clark](https://github.com/mattyarmouth)**, AI-first: I set the requirements and design, made the decisions, and reviewed, tested and deployed the work, with [Claude Code](https://claude.com/claude-code) as my pair-programmer.

> **Core rule: a blank field is acceptable, a wrong field is not.** The engine only fills a value it can prove. Anything uncertain goes to a person, or is kept in the contact's notes. It never guesses.

<p>
  <img src="docs/images/phone-match.jpg" width="19%" alt="Phone app: matching the columns" />
  <img src="docs/images/phone-review.jpg" width="19%" alt="Phone app: review summary with 21 automatic tidy-ups" />
  <img src="docs/images/phone-ai-check.jpg" width="19%" alt="Phone app: what the AI check sorted" />
  <img src="docs/images/phone-decide-undo.jpg" width="19%" alt="Phone app: a decision with Undo" />
  <img src="docs/images/phone-files-ready-dark.jpg" width="19%" alt="Phone app in dark mode: import files ready" />
</p>

**Try it:** the Android app downloads from [the live server's download page](https://64-227-36-164.sslip.io/download) (no sign-in to download; the app needs a login, available on request).

| | |
|---|---|
| 📱 **Phone app** — React Native, Expo SDK 58, TypeScript | [`mobile/`](mobile/) · [how it's built](#the-react-native-app) |
| 🖥️ **Web app** — React, Vite, TypeScript, Tailwind | [`web/`](web/) |
| 🔗 **Shared API types** — one contract for both apps, checked against real server responses | [`shared/`](shared/) |
| ⚙️ **Backend** — FastAPI, PostgreSQL, job worker, pure-Python cleaning engine | [`backend/`](backend/) |
| ✦ **AI check** — Claude reviews only the judgement calls the rules can't settle, with a reason for each | `backend/api/ai_review.py` |

The original design is in [`docs/SPEC.md`](docs/SPEC.md).

---

## The React Native app

The whole importer works on the phone: create an onboarding, upload a CSV or Excel file (Files, iCloud Drive, Google Drive, an email attachment), match the columns, answer the date questions, review every problem, run the AI check, decide the rest, then create and share the import files.

| | |
|---|---|
| **Stack** | Expo SDK 58 · React Native 0.88 · expo-router (file-based routes, deep links) · TanStack Query 5 (infinite lists, optimistic updates, cancellation) · TypeScript strict |
| **Shared with the web app** | API types and response contract in [`shared/`](shared/), synced into both apps and checked in CI against real server responses, so the phone app can't drift from the API |
| **Feels native** | Optimistic decisions with an Undo toast, haptics, native sheets, pull to refresh, light and dark mode that switch live, screen-reader announcements, works at 200% text size |
| **Safe on a phone** | Bearer-token sessions per device (listed and revocable on the website), Face ID / fingerprint lock, screens hidden in the app switcher, downloads cleared on sign-out, only a 401 signs you out |
| **Shipping** | EAS Build (Android APK served from the website), EAS Update for over-the-air fixes with an in-app "Restart now" banner, EAS Observe for startup and crash reporting |
| **Tests** | 69 Jest / React Native Testing Library tests (screens, hooks, offline, undo), Maestro flows on an Android emulator (normal and 200% text) and an iPhone simulator via EAS Workflows, and a Playwright run of the whole journey on the app's web build |

Code map: [`mobile/src/app`](mobile/src/app) (screens and routes) · [`mobile/src/components`](mobile/src/components) (UI kit, review flow, theme) · [`mobile/src/lib`](mobile/src/lib) (auth, upload/download, lock, telemetry, query keys) · [`mobile/.maestro`](mobile/.maestro) (device tests). More in [`mobile/README.md`](mobile/README.md).

### The web app

<img src="docs/images/web-review.jpg" width="80%" alt="Web app: review screen" />

The same journey on a bigger screen, plus the extras that suit a desk: column matching with saved layouts, "Find a record" with before-and-after values, and the customer summary.

---

## What's in this MVP

| Area | What it does |
|---|---|
| **Upload** | CSV/TSV/TXT/XLSX, streamed to disk, SHA-256 recorded, original stored read-only. Detects encoding (UTF-8, UTF-8 BOM, Windows-1252), delimiter (`,` `;` tab `\|`), header row, blank rows, repeated header rows, hidden/extra Excel sheets, and Excel damage (`7.7E+09`). |
| **Column matching** | Suggestions from header names and the data itself. Saved layouts ("recipes") are recognised automatically on later files, so that screen is skipped. |
| **File-level questions** | Works out date order per column (proves day-first from values like `31/01`), name order across the file, and swapped first-name/surname columns. It only asks when it can't prove the answer. |
| **Names** | Couples (`Mr & Mrs J Smith`, `John & Jane Brown`, `Dr A & Mr B Jones`, `John Smith & Jane Doe`), `Surname, First`, titles, suffixes, initials, particles (`van der Berg`, `Ó Briain`), Welsh/Irish characters, careful capitals (`MACEY` → `Macey`, not `MacEy`), organisations, executors, junk (`Occupier`, `TBC`, phone numbers), and contradictions (`Taylor Grace`, `SMITH John`) sent to review. |
| **Phones** | libphonenumber (UK), multiple numbers per cell, restores missing leading zero (logged), `+44 (0)`, extensions. Excel-damaged or invalid numbers are kept in notes, never put in phone fields. |
| **Emails / postcodes / dates** | Email validation, splitting and possible-typo suggestions (never auto-fixed). UK postcode format and normalisation, plus postcodes typed in the wrong column. Dates as plain calendar dates (no BST off-by-one), Excel serials, placeholders, two-digit years. |
| **Safety** | Garbled-character repair (`Â£` → `£`), card-number detection (Luhn), CSV-formula neutralising, nothing shown in the UI that contains a card number. |
| **Review** | Plain-English cards grouped by problem, with examples, bulk choices, "look at each one", type-a-correct-name (checked before it's accepted), confirmation for big bulk changes, and undo. Decisions are remembered per customer, so a fresh export only shows new problems. |
| **Export** | Renders the template from config, runs pre-flight checks (required, allowed values, max length), and writes the import CSV, a "not imported" CSV with reasons, a customer summary (HTML) and a manifest with checksums. Rows in always equal imported + not imported, or nothing is written. |
| **Find a record** | Search by name, reference, email or postcode. Shows source file row and line, original vs final values, what changed, and decisions made. |
| **Crash safety** | One bad row never stops a job. An error budget stops a systematically wrong job with a plain explanation. Work is checkpointed in chunks, written atomically, and resumes after a worker crash with identical output. |
| **Auth** | One user type. Email and password (Argon2), httpOnly SameSite session cookie, login rate limiting, CSRF header check, security headers, audit log. |

---

## Running it

### Docker (production-style)
```bash
cp .env.example .env            # set a long POSTGRES_PASSWORD
docker compose up -d --build
docker compose exec api python -m api.scripts.create_user you@yourcompany.co.uk   # prompts for a password (12+ chars)
# open http://localhost:8000
```
Put a TLS-terminating proxy in front of `api` (cookies are `Secure`), host in a UK region, and use an encrypted volume for `importdata`.
Schedule `docker compose exec api python -m api.scripts.cleanup` daily. It deletes files for projects marked complete more than `RETENTION_DAYS` ago.

### Single small server (DigitalOcean droplet)
`deploy/` has everything for one Ubuntu 24.04 droplet: paste `deploy/digitalocean-user-data.sh` into **User data** when creating it.
It adds swap, installs Docker, sets up the firewall and makes a read-only GitHub deploy key on the server.
Once that public key is added to the repo's **Deploy keys**, it clones the repo and runs `deploy/install.sh`, which starts Postgres, the API, the worker and Caddy (automatic HTTPS) at `https://<server-ip-with-dashes>.sslip.io`.
- Create a login (in the droplet console): `cd /opt/importer && bash deploy/create-login.sh you@yourcompany.co.uk`
- Update to the latest code: `cd /opt/importer && git pull && bash deploy/install.sh`
- Use your own domain: point an A record at the server, set `SITE_ADDRESS` in `/opt/importer/.env`, then re-run `install.sh`.
- `TEST_MODE=1` in `.env` accepts the sample data's fake phone numbers. **Set it to 0 before using real customer data.**

### Local development
Requires Python 3.12+, Node 22, and PostgreSQL 16 running locally (`postgres` user, trust auth, databases `importer` and `importer_test`).
```bash
python -m venv .venv && .venv/bin/pip install -r backend/requirements-dev.txt
(cd web && npm ci && npm run build)
source scripts/dev-env.sh && (cd backend && ../.venv/bin/python -m api.scripts.create_user onboarding@example.com)
scripts/dev.sh            # API :8000, worker, Vite :5173
```
`scripts/dev-env.sh` sets `IMPORTER_ALLOW_TEST_PHONE_RANGES=1` so the sample data's Ofcom drama numbers (07700 900xxx) count as valid. **Never set this in production.**

### Command line (developers)
```bash
cd backend
../.venv/bin/python -m engine.cli profile ../sample-data/contacts_export.csv
../.venv/bin/python -m engine.cli process ../sample-data/contacts_export.csv /tmp/run1
../.venv/bin/python -m engine.cli export /tmp/run1 /tmp/out BATCH1
```

---

## Testing

| Suite | Command | Result in this build |
|---|---|---|
| Engine: names, rules, golden key, torture files, crash/resume, decisions, Hypothesis properties | `cd backend && pytest -q` | **237 passed** (API included) |
| API + worker against real Postgres, including worker-crash recovery and a recorded API contract for both apps | included above (`tests/test_api.py`) | **42 passed** |
| 1,000,000-row performance | `RUN_SLOW=1 pytest tests/test_performance.py` | **passed in 2m38s** including generating the file (~2m10s for profile + process + export on 2 vCPUs; limit is 5 min), peak RAM ~720 MB |
| Web components (Vitest) | `cd web && npx vitest run` | **14 passed** |
| Phone app (Jest + React Native Testing Library) | `cd mobile && npm test` | **69 passed** |
| End-to-end (Playwright): web app on Chrome, Firefox and Safari engines, phone-size web, and the phone app's web build | `cd web && npx playwright test` | **26 scenarios** |
| Phone app on real emulators (Maestro, via EAS Workflows): Android at normal and 200% text, iPhone simulator | `mobile/.eas/workflows/emulator-tests.yml` | runs on every phone-app push |
| Nightly e2e: crash recovery (`kill -9` the worker mid-run) and visual snapshots | `npx playwright test --project=setup --project=nightly` | **3 passed** |

Every Playwright screen check runs **axe accessibility** (no serious/critical violations), a **jargon scan** (no issue codes or rule IDs visible), a card-number scan, and fails on **browser console errors**. The happy-path test compares the downloaded import file **byte for byte** with `web/e2e/fixtures/expected_contacts_import.csv` and checks its SHA-256 against the manifest.

**Golden key:** every planted problem in `sample-data/edge_cases_key.csv` (contacts) has an explicit expected outcome in `backend/tests/test_golden.py`. **Torture folder:** `backend/tests/torture/` holds files with an unclosed quote, empty and headings-only files, binary data, a huge field, cp1252, a BOM, semicolons, repeated headers, extra columns, Excel damage, an XLSX with hidden sheets, swapped name columns, and ambiguous and mixed dates.

**Property test that matters most:** for thousands of random inputs, every first name, surname and initial the name parser outputs must appear in the input. The parser cannot invent name content.

---

## Configuration (no code changes needed)

| File | Purpose |
|---|---|
| `config/templates/contacts_import_v1.yaml` | **The output template. It's an example – replace the column names and limits with the target system's real contacts import template.** Joint contacts use `Title1…/Title2…` columns. |
| `config/recipes/*.yaml` | Built-in column-matching recipes. Recipes saved in the app are stored in the database. |
| `config/lookups/forenames.txt`, `surnames.txt` | Name lists used **only to spot contradictions**. They are deliberately small. Swap in fuller lists (e.g. ONS data) for better detection, and keep names used both ways (James, Thomas) in both files. |
| `config/settings.yaml` | Chunk size, error budget, thresholds, placeholder dates, bulk-confirm threshold. |

All user-facing wording is in `backend/engine/messages.py`.

---

## Architecture
```
React web app (Vite, TS, Tailwind, TanStack Query)     React Native phone app (Expo, expo-router, TanStack Query)
   │  /api (session cookie + X-Requested-With)              │  /api (per-device bearer token)
   └──────────────────────── shared/ API types ─────────────┘
   │
FastAPI ── PostgreSQL (users, sessions, projects, files, recipes, runs, jobs, issues, decisions, exports, feedback, audit)
   │
Job queue (Postgres SKIP LOCKED, heartbeats, stale-job re-queue) ──► Worker
   │                                                                   │
   │                                     engine (pure Python, no API/UI dependency)
   │                                     readers → profile → contacts plugin → runner (chunks) → export
   ▼
DATA_DIR: uploads/<file>/original.* (read-only) · runs/<run>/chunks/*.jsonl · runs/<run>/exports/<batch>/
```
"Find a record" queries the run's checkpoint files with DuckDB.

---

## Differences from the spec, and known limits

- **Plain-English text lives in the backend** (`engine/messages.py`) rather than `web/src/copy`. That gives one source for the UI, the "not imported" file and the customer summary.
- **Bulk decisions** over 500 records need a confirmation. The spec's *second reviewer* needs roles, so it's left for the roles phase.
- **Recipes** support matching columns, including several columns into phone, email or notes. `split`, `unpivot` and `join` come with the tenancies phase, alongside the DuckDB staging joins.
- **Postcode existence** (ONS Postcode Directory) isn't bundled. Only the format is checked.
- **Database migrations** use `create_all`. Add Alembic before the first production schema change.
- **Not run in this build environment:** Firefox and WebKit Playwright projects (browsers couldn't be downloaded here; CI installs them), and `docker compose up` (no Docker daemon; the Compose file validates). Both are covered by `.github/workflows/ci.yml`.
- **Speed:** processing is single-process per job. For much bigger files, split chunks across processes; the runner's chunk files already allow this.
