# Estate Data Importer

An internal web app that turns messy data exports from estate agents' old CRMs into clean, structured CSV files ready for import into our software during customer onboarding.

> **Core rule: a blank field is acceptable, a wrong field is not.**
> The engine only fills in a value it can prove. Anything uncertain goes to a human. It never guesses.

---

## 1. Goals

- Accept exports in any shape (different CRMs, column names, encodings and layouts) and produce CSVs that match our import templates exactly.
- Never import incorrect data. Uncertain values are routed to review; nothing is silently guessed.
- Handle **1,000,000+ records** per file, quickly and without crashing.
- Usable by **non-technical onboarding staff**: plain language, guided steps, no engine jargon.
- Every output value is traceable back to its source file, row and the rule that produced it.

## 2. MVP scope

**In scope**
- Record types: **Contacts** and **Tenancies** (tenancies include a minimal property address reference).
- File types: CSV, TSV, XLSX.
- UK data only.
- One user login type (**User**), with full access to all features.
- Guided web workflow: Upload → Map → Confirm → Review → Export.
- Output: CSV files matching our import templates, plus a manifest and a customer summary report.

**Out of scope for MVP (planned later)**
- Properties/listings, applicants, compliance certificates, viewings/offers, notes history.
- Media/image pipeline.
- Client accounts/money (separate project).
- Multiple roles/permissions, SSO.
- Access `.mdb`, SQL dumps, XML/JSON exports.

## 3. Tech stack

| Layer | Choice |
|---|---|
| Frontend | React 18 + TypeScript + Vite |
| UI | Tailwind CSS + shadcn/ui |
| Data fetching | TanStack Query |
| Tables/grids | TanStack Table (virtualised rows) |
| Routing | React Router |
| API | Python 3.12 + FastAPI + Pydantic |
| Engine | Python: Polars, DuckDB (staging), `phonenumbers` (libphonenumber) |
| App database | PostgreSQL |
| Background jobs | Postgres-backed job queue (e.g. Procrastinate), separate worker process |
| File storage | Encrypted disk or S3-compatible storage in a **UK region** |
| Auth | Email + password (Argon2 hashing), httpOnly secure session cookies |
| Deployment | Docker Compose: `web`, `api`, `worker`, `postgres` |
| Testing | Vitest + React Testing Library (components), **Playwright** (end-to-end UI), pytest + Hypothesis (engine) |

## 4. Architecture

```
React web app (browser)
        │  HTTPS (session cookie)
        ▼
FastAPI  ──── PostgreSQL (users, projects, jobs, mappings, decisions, audit)
        │
        ▼
Job queue ──► Worker
               │
               ├─ Readers      (CSV/TSV/XLSX, encoding + delimiter detection)
               ├─ DuckDB staging (raw tables, profiling, joins)
               ├─ Core engine  (pure, deterministic rules with IDs + versions)
               │     ├─ entity plugin: contacts
               │     └─ entity plugin: tenancies
               └─ Writers      (template configs → CSV + manifest + reports)
               │
               ▼
        File storage (originals read-only + run outputs)
```

**Design rules**
- The engine is a pure Python library with **no dependency on the API or UI**. It can be run from a CLI for testing.
- Each record type is a **plugin**: schema + field normalisers + cross-field rules + output template config.
- Every rule has an **ID and version** (e.g. `NAME.COUPLE_SPLIT@1`). Every changed value records the rule that changed it.
- **Deterministic:** same input + mapping version + rules version + decisions → byte-identical output.

## 5. Folder structure

```
/
├── apps/
│   ├── web/                    # React frontend
│   │   ├── src/
│   │   │   ├── pages/          # Login, Projects, Upload, Mapping, Decisions, Review, Results, Explain
│   │   │   ├── components/     # IssueCard, MappingRow, ProgressSteps, DataPreview, etc.
│   │   │   ├── api/            # typed API client + TanStack Query hooks
│   │   │   ├── copy/           # all plain-language UI text + issue messages
│   │   │   └── lib/
│   │   └── tests/
│   └── api/                    # FastAPI app
│       ├── routes/
│       ├── auth/
│       ├── models/             # SQLAlchemy models
│       └── jobs/               # job definitions that call the engine
├── engine/
│   ├── readers/
│   ├── staging/                # DuckDB load + profiling
│   ├── rules/                  # names, dates, phones, emails, postcodes, money, enums
│   ├── entities/
│   │   ├── contacts/
│   │   └── tenancies/
│   ├── writers/
│   ├── runner/                 # chunking, checkpoints, resume, error budget
│   └── cli.py
├── config/
│   ├── templates/              # output CSV template configs (YAML)
│   ├── recipes/                # source-system mapping recipes (YAML)
│   └── lookups/                # titles, name frequency lists, enum synonyms
├── tests/
│   ├── golden/                 # hand-labelled expected outputs
│   └── torture/                # worst real-world files (anonymised)
├── docker-compose.yml
└── README.md
```

## 6. Authentication (single user type)

- One role: **User**. All users can do everything in the app.
- Users are created by a seeded admin script (`python -m api.scripts.create_user`). No public sign-up.
- Email + password, Argon2 hashing, minimum 12 characters.
- Session stored in an httpOnly, Secure, SameSite=Lax cookie; 8-hour expiry; logout invalidates the session server-side.
- Login rate limiting (e.g. 5 attempts per 15 minutes per email + IP).
- Every action is written to the audit log with the user ID.
- **Future:** add roles (Onboarder / Data specialist / Admin), SSO and 2FA. Keep a `role` column on `users` now (default `user`) so this is a non-breaking change later.

## 7. User workflow (screens)

All screens use plain English. No rule IDs, codes, or technical terms are shown to the user. Every screen has **one clear next action** and a step indicator.

| # | Screen | What the user does |
|---|---|---|
| 1 | **Login** | Sign in. |
| 2 | **Projects** | See customer onboarding projects with a traffic-light status. Create a new project (customer name, source CRM). |
| 3 | **Upload** | Drag in files and choose what each file contains (Contacts / Tenancies). The app detects file type, encoding and layout automatically and shows a preview plus any early warnings (e.g. "This file looks like it was saved in Excel; some phone numbers may be damaged"). |
| 4 | **Match columns** | Only shown if no saved recipe matches. Each source column shows sample values and a suggested target field. User confirms or changes via dropdown. Can save as a recipe for this CRM. |
| 5 | **Confirm a few things** | File-level questions, one per card, e.g. "Are dates in this file written day-first (31/01/2024)?" with examples. |
| 6 | **Processing** | Progress bar with estimated time. Safe to close the tab; the job continues. |
| 7 | **Review** | Issue cards grouped by pattern (see §11). Each card: plain explanation, example rows, 2–3 buttons, safe option as default. Bulk accept/reject. Undo. |
| 8 | **Results** | Counts that add up (rows in = clean + reviewed + not imported), download import CSVs, customer summary report, list of rows not imported and why. |
| 9 | **Explain a record** | Search by name or old system ID → see source file/row, original values, final values, and what changed (in plain English). |

**Every screen** also has a "Something looks wrong" button that captures the current record/value for the dev team (becomes a test case).

## 8. Processing pipeline

```
Ingest → Stage (DuckDB) → Profile (pass 1) → Map (recipe) → Normalise (pass 2, streamed in chunks)
      → Validate + cross-field checks → Route (clean / review / not imported) → Write (template CSV + manifest)
```

**Pass 1: profile the whole file** and make file-level decisions:
- Column type detection (postcode, phone, email, date, money, name).
- Date format per column: any value with first number > 12 proves day-first. If all values are ambiguous, ask the user (screen 5).
- Swapped name columns: if the "first name" column mostly contains surnames, swap for the whole file.
- Name order convention for full-name fields (e.g. "98% of detectable rows are first-name-first").

**Pass 2: stream rows in chunks** (default 50,000) and apply rules.

### Field status (per value)
| Status | Meaning | Imported automatically? |
|---|---|---|
| `confirmed` | Structurally certain | Yes |
| `normalised` | Changed only by a known safe rule (formatting) | Yes |
| `suggested` | Likely, but not proven | No → review |
| `unresolved` | Could not decide | No → review |

### Record status
`clean` · `review` · `not_imported` (with reason)

## 9. Canonical schemas (MVP)

Internal format between engine stages is **JSON Lines**, one record per line.

### Contact
```json
{
  "source": { "file_id": "f_123", "row": 18423, "legacy_id": "C-00981" },
  "contact_type": "person | household | organisation | executors | unknown",
  "people": [
    { "title": "Mr", "first_name": null, "initials": null, "last_name": "Smith", "suffix": null }
  ],
  "organisation_name": null,
  "salutation": "Mr & Mrs Smith",
  "phones": [ { "number": "+447700900123", "type": "mobile" } ],
  "emails": [ "j.smith@example.com" ],
  "address": { "line1": "", "line2": "", "town": "", "county": "", "postcode": "SW1A 1AA" },
  "raw": { "name": "MR & MRS SMITH" },
  "fields_status": { "people[0].last_name": "confirmed" },
  "changes": [ { "field": "postcode", "rule": "POSTCODE.FORMAT@1", "from": "sw1a1aa", "to": "SW1A 1AA" } ],
  "status": "clean",
  "issues": []
}
```

### Tenancy
```json
{
  "source": { "file_id": "f_124", "row": 552, "legacy_id": "T-2291" },
  "property": { "legacy_id": "P-114", "address": { "line1": "", "town": "", "postcode": "" } },
  "tenant_legacy_ids": [ "C-00981" ],
  "start_date": "2024-04-01",
  "end_date": null,
  "is_periodic": true,
  "rent": { "amount": 1200.00, "frequency": "monthly | weekly | per_person_weekly | quarterly | annually" },
  "deposit": { "amount": 1384.61, "scheme": "DPS | TDS | mydeposits | other | null", "reference": "" },
  "status": "current | ended | pending | unknown",
  "raw": {},
  "fields_status": {},
  "changes": [],
  "status_record": "clean",
  "issues": []
}
```

**Dates are stored as plain dates (`YYYY-MM-DD`) with no time and no timezone.** Never convert to datetimes (avoids the BST off-by-one-day bug).

## 10. Rules (MVP)

### Names
A contact can hold **multiple people**.

| Input | Output | Route |
|---|---|---|
| `Mr John Smith` | Mr / John / Smith | Auto |
| `SMITH, John` | John / Smith (comma = surname first) | Auto |
| `Mr & Mrs Smith` | 2 people, first names blank | Auto |
| `John & Jane Smith` | 2 people, shared surname | Auto |
| `John Smith & Jane Doe` | 2 people, separate surnames | Auto |
| `Mr & Mrs J Smith` | 2 people; initial kept on salutation, not assigned to a person | Auto + flag |
| `James Thomas` in a first-name-first file | James / Thomas | Auto |
| `Smith John` contradicting file convention | Not split; kept whole | Review |
| `ABC Lettings Ltd`, `The Trustees of…` | Organisation | Auto |
| `Exors of the late Mrs J Smith` | Executors | Review |
| `Occupier`, `TBC`, `test`, phone/email in name | Junk | Not imported or Review |

Rules:
1. Structural signals first: commas, `&`/`and`, titles (Mr, Mrs, Ms, Miss, Mx, Dr, Rev, Prof, Sir, Lady, Capt…), suffixes (Jr, Snr, OBE…), company words (Ltd, LLP, Trust, Estates…).
2. File-level convention second.
3. Name-frequency lists **only detect contradictions**; they never trigger a swap on their own.
4. Re-case only ALL-CAPS or all-lowercase values. Handle Mc/Mac, O', hyphens, particles (van der, de la). Leave mixed case untouched.

### Dates (tenancies)
| Check | Action |
|---|---|
| Ambiguous DD/MM vs MM/DD column | Decide per column; ask user once if unprovable |
| End before start | Review |
| Blank end date | Valid (periodic). Never invent an end date |
| Placeholder dates (`01/01/1900`, `31/12/2099`, `30/12/1899`) | Treat as blank + flag |
| Length < 1 month or > 5 years | Flag |
| Status "current" but end date in past | Flag (likely periodic); don't change status |
| Overlapping tenancies on same property | Flag |
| Two-digit year | Review unless unambiguous |
| Excel serial dates | Convert (rule-logged) |

### Phones
- Parse with libphonenumber, region `GB`, output E.164.
- Split multiple numbers in one cell.
- 10-digit number starting with 1, 2 or 7 in a phone column → restore leading zero (rule-logged).
- Scientific notation (`7.7E+09`) → **cannot be recovered**, flag.

### Emails
- Validate syntax, lowercase domain, split multiples.
- Likely typos (`gmial.com`) → `suggested` only, never auto-fixed.

### Postcodes
- Normalise format (`sw1a1aa` → `SW1A 1AA`).
- Validate against ONS Postcode Directory (bundled lookup). Terminated postcodes → flag, not reject.
- Detect postcodes in the wrong column.

### Money
- Parse amount + frequency (`pcm`, `pw`, `pppw`, `pa`, `pq`).
- **Never convert between frequencies.**
- Optional warning: deposit above Tenant Fees Act cap (5 weeks' rent; 6 weeks if annual rent ≥ £50k). Warning only.

### Text safety
- Neutralise CSV injection: cells starting with `=`, `+`, `-`, `@`.
- Fix mojibake (`Â£` → `£`).
- Flag likely card numbers (Luhn check) in any free-text field.

## 11. Review queue

- Issues are **grouped by pattern**, not shown row by row. Example card:

  > **We couldn't tell which part is the first name in 412 names**
  > e.g. "Smith John", "Taylor Grace", "Brown Oliver"
  > [Keep as full name] [Swap these to first-name-first] [Show me all 412]

- Safe option is always the default.
- Decisions are stored against a **fingerprint of the raw value + issue type**, so re-runs (e.g. a final export before go-live) reuse them automatically and only **new** issues appear.
- Bulk decisions show a confirmation with the number of rows affected.
- Every decision is in the audit log and can be undone.
- All issue text lives in `apps/web/src/copy/issues.ts`, keyed by issue code. The UI never shows the code itself.

## 12. Configuration

Config is YAML, versioned, and validated on load. **Config can make checks stricter, never switch safety checks off.**

Layering: `global defaults → source-system recipe → project overrides`.

### Output template config (example; replace with our real template)
```yaml
template: contacts_import_v1
entity: contacts
file_name: "contacts_{project}_{batch}.csv"
encoding: utf-8
quote_all: true
date_format: "%d/%m/%Y"
joint_contacts: separate_columns   # or: one_row_per_person
columns:
  - { name: LegacyRef,      from: source.legacy_id,          required: true }
  - { name: Title1,         from: people[0].title,           max_length: 20 }
  - { name: FirstName1,     from: people[0].first_name,      max_length: 50 }
  - { name: LastName1,      from: people[0].last_name,       required: true, max_length: 50 }
  - { name: Title2,         from: people[1].title }
  - { name: FirstName2,     from: people[1].first_name }
  - { name: LastName2,      from: people[1].last_name }
  - { name: Salutation,     from: salutation }
  - { name: Mobile,         from: phones[type=mobile][0].number }
  - { name: Email,          from: emails[0] }
  - { name: Postcode,       from: address.postcode }
  - { name: ImportBatchId,  from: run.batch_id,              required: true }
```

### Source recipe (example)
```yaml
recipe: example_crm_contacts
version: 1
match_headers: ["ContactID", "Fullname", "Tel1", "Tel2", "Email", "Addr1", "Addr2", "Town", "PCode"]
steps:
  - rename: { ContactID: legacy_id, Fullname: full_name, PCode: postcode }
  - combine: { into: phones_raw, from: [Tel1, Tel2] }
  - combine: { into: address_lines, from: [Addr1, Addr2, Town] }
lookups: {}
```

Allowed recipe operations (MVP): `rename`, `combine`, `split`, `unpivot`, `join`, `lookup`.

## 13. Robustness & crash safety

| Failure | Behaviour |
|---|---|
| A single row throws an error | Row marked `not_imported` with reason; job continues |
| Systematic failure (> 5% rows failing, configurable) | Job stops itself and explains why in plain English |
| Worker crash mid-job | Resume from last completed chunk; output identical |
| Half-written output | Outputs written to temp, renamed only when complete; manifest (row counts + SHA-256) must match |
| Unclosed quote swallows file | Field-count check; quote-recovery mode; report the line |
| Huge cells / zip bombs / hidden sheets / merged cells | Size caps; all sheets listed; multi-row headers detected |
| Repeated headers, totals rows, blank rows | Skipped and reported |
| Logs | Contain row numbers + issue codes only. **Never personal data.** |

Originals are stored **read-only** with a SHA-256 hash. Each run records: input hash, recipe version, rules version, decisions version.

## 14. Security & GDPR

- All data stored and processed in the UK.
- Encryption at rest and in transit (TLS).
- No files by email; uploads via the app only.
- Audit trail of uploads, decisions and downloads.
- Source files and outputs **auto-deleted N days after project is marked complete** (default 30, configurable).
- Option per project to exclude stale records (e.g. contacts inactive 6+ years).

## 15. API (MVP)

```
POST   /auth/login
POST   /auth/logout
GET    /auth/me

GET    /projects
POST   /projects
GET    /projects/{id}

POST   /projects/{id}/files                 # upload
GET    /files/{id}/preview
GET    /files/{id}/mapping                  # suggested mapping / matched recipe
PUT    /files/{id}/mapping
GET    /files/{id}/questions                # file-level decisions
PUT    /files/{id}/questions

POST   /files/{id}/runs                     # start processing
GET    /runs/{id}                           # status + progress
GET    /runs/{id}/issues                    # grouped issue cards
POST   /runs/{id}/decisions                 # bulk decisions
POST   /runs/{id}/decisions/{decisionId}/undo
GET    /runs/{id}/results
GET    /runs/{id}/downloads/{artifact}      # csv | manifest | report

GET    /projects/{id}/explain?q=            # explain a record
POST   /feedback                            # "something looks wrong"
```

## 16. Database tables (MVP)

`users` · `sessions` · `projects` · `files` · `recipes` · `mappings` · `file_questions` · `runs` · `run_chunks` (checkpoints) · `issues` · `decisions` · `feedback` · `audit_log`

## 17. Testing

- **Golden set:** 1,000–2,000 hand-labelled real (anonymised) values with expected output. Run on every build.
- **Torture folder:** the worst real files received. Every reader must survive them.
- **Property-based tests** (Hypothesis) on every parser: never crash, never output a value without a status.
- **Dedicated test:** BST date off-by-one.
- **Rule change diff:** any rule change runs against all golden + stored historical files and produces a diff report that must be approved.
- **Frontend components:** Vitest + React Testing Library tests for every screen and key component (IssueCard, MappingRow, ProgressSteps).

### End-to-end UI tests (Playwright)

Playwright drives the real app in a browser against the full Docker Compose stack (web, api, worker, postgres) seeded with a test user and anonymised sample files.

**Setup**
- Tests live in `apps/web/e2e/`; sample input files in `apps/web/e2e/fixtures/`.
- Log in once in a setup project and reuse the saved `storageState`, so tests don't repeat the login steps.
- Run on **Chromium, Firefox and WebKit**.
- Use role- and label-based locators (`getByRole`, `getByLabel`) rather than CSS selectors. This keeps tests stable and also checks the UI is accessible.
- On failure, keep the **trace, screenshot and video** (`trace: 'retain-on-failure'`) for debugging.
- Reset the database between test files, so tests don't depend on each other.

**Core scenarios**
| # | Scenario | Checks |
|---|---|---|
| 1 | Login / logout / wrong password / rate limit | Errors shown in plain English; session ends on logout |
| 2 | **Happy path:** create project → upload contacts CSV → matched recipe → process → review → download | Downloaded CSV matches the expected golden file byte for byte |
| 3 | Unknown CRM file → manual column matching → save recipe → upload a second file | Second file skips the mapping screen |
| 4 | Ambiguous date file | "Day-first?" question appears; the answer changes the output |
| 5 | Review queue | Grouped cards, bulk accept, confirmation count, undo restores the previous state |
| 6 | Re-run with a newer export | Only new issues appear; previous decisions are reused |
| 7 | Damaged files (unclosed quote, Excel-damaged phones, wrong encoding, empty file, XLSX with hidden sheets) | Friendly message with the next action; no crash, no blank screen |
| 8 | **Crash recovery:** stop the worker mid-run, restart it | Progress resumes; results and downloads are identical to an uninterrupted run |
| 9 | Close the tab during processing, reopen | Job still running; progress shown correctly |
| 10 | Results screen | Counts add up (in = clean + reviewed + not imported); manifest checksums match the files |
| 11 | Explain a record | Search finds the record; shows source row, original vs final values |
| 12 | "Something looks wrong" button | Feedback saved with the correct record reference |
| 13 | Large file (e.g. 200k rows) | UI stays responsive; progress bar updates; review grid scrolls smoothly (virtualised) |

**Extra checks**
- **Accessibility:** run `@axe-core/playwright` on every screen; no serious or critical violations.
- **Visual regression:** `toHaveScreenshot()` on key screens (Upload, Review, Results) to catch layout breaks.
- **No jargon:** a test scans every screen for rule IDs or issue codes (e.g. `/[A-Z]+\.[A-Z_]+@\d/`) and fails if any appear.
- **No console errors:** fail a test if the browser console logs an error.

**CI**
- Run the full Playwright suite on every pull request against the Docker Compose stack.
- Publish the HTML report and traces as CI artefacts.
- Large-file and visual tests run nightly so pull requests stay fast.

## 18. Acceptance criteria (MVP done when…)

- [ ] Zero auto-accepted errors on the golden set.
- [ ] ≥ 90% of records auto-clean for the pilot CRMs.
- [ ] 1,000,000 rows processed in under 5 minutes on the target server.
- [ ] Killing the worker mid-run and restarting produces identical output.
- [ ] A non-technical team member completes a sample onboarding **without help** in a usability test.
- [ ] Spot-check of 100 random auto-accepted records per pilot onboarding finds zero errors.
- [ ] Output CSVs import into a sandbox account of our software with zero rejected rows.
- [ ] All Playwright core scenarios pass on Chromium, Firefox and WebKit, with no serious accessibility violations.

## 19. Build order

1. Repo setup, Docker Compose, Postgres, auth (single user type), Projects page. **Set up Playwright and CI here**, starting with the login tests, and add each screen's scenarios as that screen is built.
2. Readers + DuckDB staging + profiling + upload/preview screen.
3. Contacts plugin: names, phones, emails, postcodes + golden tests.
4. Template writer + pre-flight + manifest + results screen.
5. Mapping screen + recipes; file-level questions screen.
6. Job runner: chunks, checkpoints, resume, error budget, progress.
7. Review queue (grouped cards, decisions, undo, decision memory).
8. Tenancies plugin: dates, money, deposits, cross-field checks.
9. Explain-a-record, feedback button, customer summary report.
10. Hardening: torture folder, Hypothesis, performance tuning, usability test, pilot.

## 20. Later phases

- Roles (Onboarder / Data specialist / Admin), SSO, 2FA.
- Properties/listings, applicants, compliance certificates, viewings/offers, notes.
- Media pipeline (images, floorplans).
- Cutover diff ("37 new, 12 changed since trial run").
- Metrics dashboard (review rate per CRM, auto-accept error rate, hours per onboarding).
- Promote repeated reviewer decisions to rules.
- Additional readers (Access, SQL dumps, XML/JSON).
