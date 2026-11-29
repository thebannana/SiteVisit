# Architecture & technical documentation

This document explains how Reonic Site Visit Copilot works internally: the system design, the AI pipeline, the data model, the main flows, every external service, security, resilience, the evaluation method and the known limitations. For setup see the [README](../README.md); for endpoint details see [API.md](API.md).

## Contents

1. [Problem and approach](#1-problem-and-approach)
2. [System overview](#2-system-overview)
3. [The AI pipeline](#3-the-ai-pipeline)
4. [Handling Reonic's domain rules](#4-handling-reonics-domain-rules)
5. [Data model](#5-data-model)
6. [Main flows](#6-main-flows)
7. [Partner integrations](#partner-integrations)
8. [Telemetry and analytics](#telemetry-and-analytics)
9. [Frontend](#9-frontend)
10. [Security](#security)
11. [Resilience and demo mode](#11-resilience-and-demo-mode)
12. [Evaluation](#evaluation)
13. [Performance](#13-performance)
14. [Known limitations and next steps](#14-known-limitations-and-next-steps)

---

## 1. Problem and approach

A technical site visit for solar PV and heat pumps produces three kinds of raw material:

- **Photos:** 30–80 per visit, with random file names, macOS zip junk, glare, blur and duplicates.
- **A conversation:** typically an hour, with speakers only labelled "Speaker 1/2/3". The homeowner's rough guesses and the consultant's measurements are mixed together, sometimes with a reference video playing in the background.
- **A Reonic checklist:** 100+ items in blocks and segments, with Radio, Checkbox, Freetext and Image items, multi-slot photo items (`parts`), and conditional show/hide logic.

Filling the checklist by hand is slow and error-prone. Our approach:

- **Never one giant prompt.** Four specialised stages with structured JSON output, each testable on its own.
- **Evidence or nothing.** Every answer must cite a photo or a verbatim quote; anything else is `missing`. Contradictions become `conflict`, never a silent pick.
- **Deterministic guards around the LLM.** TypeScript validates every ID, evaluates conditional logic, filters junk, scores photo quality and refuses to fill signature or display items, whatever the model returns.
- **The human stays in charge.** The consultant reviews with the evidence beside each answer, edits freely, and signs with an SMS code. AI never signs.

## 2. System overview

```mermaid
flowchart LR
  subgraph Browser
    UI["Next.js pages + React components<br/>(review, stepper, recorder)"]
  end
  subgraph Server["Next.js 16 server (Node.js)"]
    API["Route handlers /api/*<br/>zod validation + session check"]
    LIB["lib/server<br/>reports, users, sessions, transcriptions"]
    PIPE["lib/pipeline<br/>4-stage AI pipeline"]
    DB[("SQLite<br/>node:sqlite<br/>./data")]
    FILES[("Photo uploads<br/>./data/uploads")]
  end
  GEM["Google Gemini<br/>gemini-3.8-flash"]
  VON["Vonage<br/>Verify v2 + SMS"]
  GRA["Gradium<br/>text-to-speech"]
  TAV["Tavily<br/>regulation search"]
  CH[("ClickHouse Cloud<br/>telemetry")]

  UI -- "fetch, httpOnly cookie" --> API
  API --> LIB
  API --> PIPE
  LIB --> DB
  LIB --> FILES
  PIPE --> GEM
  PIPE --> TAV
  PIPE --> CH
  LIB --> GEM
  LIB --> VON
  LIB --> GRA
```

**Layers**

| Layer | Location | Responsibility |
| --- | --- | --- |
| Pages | `src/app/(app)/**/page.tsx`, `src/app/login` | Server components: check the session, load data directly from `lib/server`, render. |
| Client components | `src/components/` | Interactive UI: stepper, checklist renderer, evidence inspector, recorder, sign/reopen dialogs. They talk to the API through `components/api.ts`, which separates "server unreachable" from real errors. |
| Route handlers | `src/app/api/` | Thin HTTP layer: session/role check, zod validation, call into `lib/server`, map errors to status codes. |
| Domain services | `src/lib/server/` | Database access, report state machine, signing, users, sessions, Vonage, Gradium, transcriptions. |
| AI pipeline | `src/lib/pipeline/` | The 4 stages and the Gemini client. Has no knowledge of the database or HTTP. |
| Integrations | `src/lib/integrations/` | Tavily and ClickHouse clients with fallbacks. |
| Contracts | `src/types/`, `src/lib/reportTypes.ts` | Reonic's checklist schema (read-only), the pipeline result contract, API/UI shapes. |
| Edge | `src/proxy.ts`, `next.config.ts` | Per-request CSP nonce and security headers. |

The app is a single Next.js deployment with an embedded SQLite database. That's deliberate for a hackathon: no infrastructure to stand up, and everything runs offline in demo mode.

## 3. The AI pipeline

Entry point: `runSiteVisitPipeline()` in [src/lib/pipeline/runPipeline.ts](../src/lib/pipeline/runPipeline.ts). Stages 1 and 2 run in parallel, then 3, then 4.

```mermaid
flowchart TB
  P["Photos"] --> S1["Stage 1 · Vision Triage<br/>visionTriage.ts"]
  T["Transcript + voice notes"] --> S2["Stage 2 · Transcript Extractor<br/>transcriptAnalyzer.ts"]
  C["Reonic checklist"] --> S3
  S1 -- "PhotoManifest[]" --> S3["Stage 3 · Cross-Check & Schema Mapper<br/>crossCheckMapper.ts + conditionalEngine.ts"]
  S2 -- "speaker roles + claims" --> S3
  S3 -- "CopilotRunResult (draft)" --> S4["Stage 4 · Regulations + Telemetry<br/>stage4Hooks.ts"]
  S4 --> R["CopilotRunResult"]
  S4 -. "regulation lookup" .-> TAV["Tavily"]
  S4 -. "run summary" .-> CH["ClickHouse"]
```

### Gemini client ([geminiClient.ts](../src/lib/pipeline/geminiClient.ts))

- Model `gemini-3.8-flash` (override with `GEMINI_MODEL`) through `@google/genai` with a plain Developer API key.
- Every call uses **structured output**: `responseMimeType: "application/json"` plus a `responseSchema`, so the model must return the exact JSON shape.
- `generateStructured()` retries with exponential backoff on rate limits, 5xx errors, malformed JSON and truncated answers (`finishReason !== "STOP"`). An optional `validate` callback can reject a syntactically valid but incomplete answer (for example, too few checklist items covered) and trigger a retry.
- **Thinking levels** per stage (A/B tested on the eval suite): Vision `LOW`, Transcript `LOW`, judge = model default. Default judge: 99.0 % in 177 s; `MEDIUM`: 97.7 %; `LOW`: 95.4 % in 51 s. Set `GEMINI_THINKING_JUDGE=LOW` for a faster demo.
- A concurrency pool (`runWithConcurrency`) limits parallel calls.

### Stage 1: Vision Triage

For every photo, up to 6 in parallel:

1. **Junk filter (Trap 1):** drops `__MACOSX/` paths, `._*` and `.DS_Store` files and non-images *before* any AI call.
2. Gemini Vision classifies **from pixels only** (the prompt never sees the file name) into one of 16 categories (roof to cover, roof tile close-up, open meter cabinet, meter reading, heating system, boiler nameplate, outdoor unit location, wall penetration, …) plus secondary categories.
3. Extracts a factual description, the **tile type**, **OCR text** (meter serial numbers such as `1ESY…`, 1.8.0/2.8.0 readings, boiler brand, model, year and kW), **hazards** (`old_meter_cabinet`, `screw_fuses`, `corrugated_asbestos_roof`, `tight_clearance`, …) and **quality flags** (`hasGlare`, `isBlurry`, `tooDark`, `fingerOrShadow`).
4. A photo whose analysis fails after retries is kept as `analysisFailed` and ends up in "unassigned photos". One bad photo never sinks a run.

Output: `PhotoManifest[]`. The eval suite can instead load a cached catalogue (`src/eval/photo_catalog.json`) for fast, repeatable runs.

### Stage 2: Transcript Extractor

1. **Speaker roles (Trap 3):** Gemini assigns each "Speaker N" a role, `Consultant`, `Homeowner`, `ReferenceVideo` or `Other`, with a rationale. Claims from reference videos or other people are dropped.
2. **Claims:** facts relevant to the checklist (topic, domain, normalised value, speaker, confidence, "rough guess" flag) with a verbatim quote, segment index and time.
3. **Quote anchoring:** each quote is re-located in the real transcript (within ±3 segments, whitespace- and case-insensitive). If the model paraphrased, the full original segment text is used and the confidence is lowered. Quotes shown as evidence are therefore always real text from the transcript.
4. Topics and normalised values are always in English, so the mapping stage works the same for German and English conversations.

### Stage 3: Cross-Check & Schema Mapper

1. **Short IDs:** checklist UUIDs are replaced by `ITEM_12` / `ITEM_12_P3` before prompting and mapped back afterwards. This cuts tokens and makes it impossible for the model to invent a valid-looking UUID.
2. **One judge call per checklist block, in parallel** (≤ 25 items per call, 4 concurrent), each validated for coverage (≥ 80 % of its items decided, otherwise retried), plus a separate call for **planner red flags**. Splitting by block fixed truncated answers on long checklists.
3. The prompt contains the photo manifests, speaker roles and claims, and rules: decide every item; consultant statements outweigh homeowner guesses; a photo that contradicts speech is a `conflict` with a note; one best photo per slot; leave a slot empty rather than force a weak match; never use defective photos for "readable" slots; "filled" requires evidence.
4. **Deterministic assembly** (`assembleRunResult`, pure TypeScript, unit-tested):
   - Radio/Checkbox answers must be valid `part.id`s of that item; otherwise → `missing`.
   - Image assignments must reference real photos and real `ImagePart.id`s, respecting `maxAttachments`. "Readable" slots only keep photos without quality issues.
   - Any answer without evidence is demoted to `missing`, with its value and photos removed.
   - **Photo-quality checkbox items** are ticked from the quality flags of the photos actually assigned in that segment.
   - `Signature`, `Title`, `Description` and display-only items are never emitted.
   - **Conditional logic** (`conditionalEngine.ts`): items hidden by `conditionalAction` (show/hide on `partFilled`) are pruned, evaluated in display order so dependents of hidden items are correct.
   - Unused photos are listed as `unassignedPhotos`; stats are computed.

### Stage 4: Regulations + Telemetry

- Each red flag is enriched with a **regulation check** (summary, source title, source URL) from **Tavily**, using a query per category (VDE-AR-N 4100 for meter cabinets, TRGS 519 for asbestos, § 14a EnWG for grid rules, EN 378 / R290 clearances for heat pumps, roof dimensions). If Tavily is unavailable, built-in citations to the same official sources are used, so every flag always has a source.
- The run summary (counts, duration, flag categories) is logged to **ClickHouse**. Telemetry failures never affect the result.

## 4. Handling Reonic's domain rules

| Rule ("trap") | Where it is enforced |
| --- | --- |
| **1. Random file names and macOS junk.** Classify from pixels; ignore `__MACOSX/` and `._*`. | `filterValidPhotos()` before any AI call (also in the browser upload filters); the vision prompt never includes file names. |
| **2. Sub-slots (`parts`).** Answers are `part.id`s; photos go to exact `ImagePart.id` slots. | Short-ID mapping plus deterministic validation of every part ID and slot in `assembleRunResult()`; UI edits send part IDs. |
| **3. Unlabelled speakers.** Infer roles; the consultant outweighs homeowner guesses; flag contradictions. | Stage 2 role assignment, the reference-video filter, judge rules, `conflict` status with `conflictNote`. |
| **4. Signatures and display items.** Never auto-filled; missing data is never invented. | Never emitted by the assembler; signatures only through the SMS-verified signing flow; evidence-free answers become `missing`. |
| **UUID safety and conditionals.** | `buildChecklistShortIndex()` and `computeVisibleItemIds()` on the server; `computeVisibility()` live in the UI as the user edits. |

## 5. Data model

SQLite file `data/sitevisit.db` (path configurable with `SITEVISIT_DATA_DIR`), opened with WAL journaling and foreign keys on. The schema is created and migrated automatically on startup ([src/lib/server/db.ts](../src/lib/server/db.ts)).

| Table | Contents |
| --- | --- |
| `users` | Username, email, name, phone (E.164), role (`admin`/`user`), scrypt password hash, must-change-password flag, temporary-password expiry, failed-login counter, lockout time. |
| `sessions` | SHA-256 hash of the session token, user, stage (`otp`, `set_password`, `active`), pending Vonage request ID, code attempts, expiry. |
| `reports` | Owner, title, status (`draft`/`closed`), the checklist used (JSON), transcript, voice notes, photo list, pipeline result, current answers, signatures, last run error, timestamps. |
| `checklists` | Imported checklist templates shared by the team (Reonic's standard checklist is built in). |
| `transcriptions` | In-app recordings: owner, title, summary, language, duration, transcript JSON. |
| `sign_requests` | Pending signature codes: report, items, phone, Vonage request ID, attempts, expiry (10 min). |
| `reopen_requests` | Pending "reopen" codes with the reason. |
| `report_events` | Audit trail per report: who signed, closed or reopened it, when and why. |

Uploaded photos are stored under `data/uploads/<report id>/` with generated names and served only through `GET /api/reports/:id/photos/:name` after an access check.

## 6. Main flows

### Sign-in with two factors

```mermaid
sequenceDiagram
  actor U as User
  participant A as /api/auth
  participant DB as SQLite
  participant V as Vonage Verify v2
  U->>A: POST /login (username, password)
  A->>DB: scrypt verify, lockout check
  A->>V: start verification (account phone)
  A-->>U: pending session cookie (stage otp, 10 min)
  U->>A: POST /verify (code)
  A->>V: check code
  alt first sign-in
    A-->>U: stage set_password
    U->>A: POST /set-password
  end
  A-->>U: active session (12 h)
```

### Report lifecycle

```mermaid
stateDiagram-v2
  [*] --> Draft: POST /api/reports (inputs)
  Draft --> Draft: generate (pipeline) · edit · sign some fields
  Draft --> Closed: last visible signature verified
  Closed --> Draft: reopen (reason + SMS code), signatures removed, kept in history
  Draft --> [*]: delete draft (also removes its telemetry)
```

- **Generation** is allowed only on unsigned drafts. A failure stores `runError` and keeps all inputs, so the user can retry.
- **Editing** autosaves through `PATCH /api/reports/:id`. The UI applies the same rule optimistically (edited → `verified`, emptied → `missing`). Segments locked by a signed `locksSegment` signature can't be edited.
- **Signing:** own signatures send a code to the account's phone; customer signatures need the customer's phone and full name. Each signature stores the signer, time, masked phone and segment, and creates a `report_events` entry.
- **Closing** happens automatically once every *visible* signature item is signed. Hidden ones (conditional logic) don't count. A checklist without signatures is closed with a single "Sign & close".
- **Reopening** (owner or admin) needs a reason and an SMS code; signatures are removed but stay in the history.

### In-app transcription

```mermaid
sequenceDiagram
  actor U as User
  participant B as Browser
  participant API as /api/transcriptions
  participant G as Gemini
  U->>B: Start / Stop recording (max 30 min)
  B->>B: MediaRecorder (webm/mp4) → decode → 16 kHz mono WAV
  B->>API: POST audio + duration + optional name
  alt ≤ 14 MB
    API->>G: inline audio + prompt (structured output)
  else larger
    API->>G: Files API upload, then prompt, then delete file
  end
  G-->>API: title, summary, language, segments [timeSeconds, speaker, text]
  API->>API: clean, sort, save (audio is discarded)
  API-->>B: id → open reading view
```

The result uses exactly the transcript shape of Reonic's sample files (`meetingName` + segments with "Speaker N" labels), so Stage 2 treats recorded and imported conversations the same way.

## Partner integrations

| Service | SDK / API | What we use it for | Code | Without it |
| --- | --- | --- | --- | --- |
| **Google Gemini** | `@google/genai` (Developer API key), structured output, Files API | All four AI tasks of the pipeline (vision, transcript analysis, checklist mapping, red flags) and audio transcription with speaker separation | `src/lib/pipeline/*`, `src/lib/server/transcriptions.ts` | Required for generation and transcription. |
| **Vonage Verify v2** | `@vonage/server-sdk` with JWT auth (application ID + private key) | One-time SMS codes for sign-in, every signature, and reopening reports | `src/lib/server/vonage.ts` | Demo mode: no SMS, code `123456`. Outside demo mode a missing configuration is a clear error, never a silent bypass. |
| **Vonage SMS API** | `@vonage/server-sdk` (API key/secret) | Texting temporary passwords to new users | `src/lib/server/vonage.ts`, `users.ts` | Demo mode returns the temporary password to the admin instead. |
| **Gradium** | REST `POST /api/speech/tts` | Spoken report summary in English or German (male flagship voices), WAV, cached per report version | `src/lib/server/gradium.ts`, `spokenSummary.ts`, `summary-audio` route | The voice-summary button reports that it's unavailable. |
| **Tavily** | `@tavily/core` | Grounding each red flag in German/EU regulation with a source link | `src/lib/integrations/tavily.ts`, `src/lib/pipeline/stage4Hooks.ts` | Built-in citations to the official sources. |
| **ClickHouse Cloud** | `@clickhouse/client` | Logging every report pipeline run (`copilot_runs`); KPIs for the admin analytics. An `eval_results` table and logger exist but the eval suite doesn't write to it yet | `src/lib/integrations/clickhouse.ts` | Same records in local JSONL files under `.clickhouse_fallback/`. |

Recipient phone numbers are never hard-coded: they come from user accounts or are typed in for customer signatures.

### Frameworks and libraries

| Package | Version | Role |
| --- | --- | --- |
| `next` | 16 | App Router, server components, route handlers, `proxy` middleware |
| `react`, `react-dom` | 19 | UI |
| `tailwindcss`, `@tailwindcss/postcss` | 4 | Styling with design tokens (`@theme`) |
| `typescript` | 5 | Strict typing |
| `zod` | 4 | Runtime validation of all inputs |
| `@google/genai` | 3.6 | Gemini |
| `@vonage/server-sdk` | 3.31 | Verify v2 + SMS |
| `@tavily/core` | 1.1 | Search |
| `@clickhouse/client` | 1.25 | Telemetry |
| `lucide-react` | – | Icons |
| `clsx`, `tailwind-merge` | – | Class name composition (`cn()`) |
| `node:sqlite`, `node:crypto` | Node built-ins | Database, scrypt hashing, tokens |
| `eslint`, `eslint-config-next` | 9 / 16 | Linting |

## Telemetry and analytics

- Each report generation logs a row to ClickHouse table `copilot_runs` (or the local fallback file): run ID, filled/missing/conflict counts, duration, flag count and categories.
- Run IDs have the form `run_<first 8 characters of the report ID>_<base-36 time>`, which ties every run to its report.
- **Analytics only reflect reports that exist.** `GET /api/admin/stats` passes the run-ID prefixes of all existing reports to `getAnalyticsKPIs()`, which restricts every aggregate (averages, top flags, recent runs) to those runs, in ClickHouse SQL (`arrayExists(p -> startsWith(run_id, p), {prefixes:Array(String)})`) and in the local fallback alike. Runs of deleted reports, older demo data and ad-hoc pipeline calls are therefore left out.
- **Deleting a draft** also deletes its runs (`ALTER TABLE copilot_runs DELETE WHERE startsWith(run_id, {prefix:String})`, and the matching lines in the local file).
- Report statistics (totals, drafts vs closed, failed generations, time to close, average field statuses, reports per user) come straight from SQLite and are always current.

## 9. Frontend

- **Design system:** semantic CSS variables in `globals.css` for canvas, surface, text levels, lines, buttons and status colours, with light and dark values. Tailwind v4 `@theme inline` exposes them as utilities (`bg-surface`, `text-fg-2`, `bg-ok-bg`, …). Monochrome by design: colour only carries status, and status is always shown with an icon and label too, never colour alone.
- **Theme:** light/dark/system, stored in `localStorage` and applied by a tiny inline script before first paint (no flash). The script carries the per-request CSP nonce.
- **Internationalisation:** typed EN/DE dictionary (`src/i18n/dictionary.ts`). The locale is stored in a cookie so server-rendered pages and client components agree; switching re-renders the server components. Only interface text is translated; data and anything sent to the server is not.
- **Responsive:** sidebar on desktop, icon rail on tablets, drawer on phones; the review side panel moves below the checklist on small screens; touch targets ≥ 44 px.
- **Accessibility:** labelled inputs, `aria-live` regions for errors and saving state, `aria-current`/`aria-pressed`/`aria-expanded`, dialogs with `role="dialog"` and Escape to close, a focus trap in the mobile drawer, `prefers-reduced-motion` respected.

## Security

| Concern | Measure |
| --- | --- |
| Passwords | scrypt (N = 16384, r = 8, p = 1, 16-byte random salt, 64-byte key), timing-safe comparison; unknown usernames are checked against a dummy hash so timing doesn't reveal accounts. Minimum 10 characters with letters and numbers; the temporary password can't be reused. |
| Sign-in | Password + SMS code every time; 5 wrong passwords → 15-minute lockout; 5 wrong codes → start over; temporary passwords expire after 24 h and must be changed at first sign-in. |
| Sessions | 32-byte random token in an `httpOnly`, `SameSite=Lax` cookie (`Secure` in production); only the SHA-256 hash is stored, so a leaked database can't be replayed. Pending sessions last 10 min, active sessions 12 h. Password resets end all sessions. |
| Authorisation | Every route checks the session; admin routes check the role; reports and transcriptions are filtered by owner (admins see all reports); inaccessible resources return 404. |
| Input validation | zod schemas for every body and query string; size and type limits on uploads (photos 15 MB each and 80 per report, audio 64 MB); checklist imports validated structurally. |
| Files | Uploads are stored outside `public/` with generated names and served only after an access check, with path-traversal protection. |
| Content Security Policy | `src/proxy.ts` sets a fresh nonce per request: `script-src 'self' 'nonce-…' 'strict-dynamic'` (no `unsafe-eval` in production), `object-src 'none'`, `frame-ancestors 'none'`, `base-uri 'self'`, `form-action 'self'`. API responses get `default-src 'none'`. |
| Other headers | `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` (microphone for the recorder only), `Cross-Origin-Opener-Policy: same-origin`, HSTS in production, no `X-Powered-By`. |
| Signatures | Never AI-filled; each needs a fresh SMS code (10-minute expiry, 5 attempts); signer name, time and masked phone are stored; every sign/close/reopen is in the audit trail. |
| Secrets | Only from environment variables; `.env*`, `*.key` and `*.pem` are git-ignored; upstream errors are logged server-side and never returned to clients. |
| Rendering | No `dangerouslySetInnerHTML` for user or AI content; checklist descriptions are rendered by a small Markdown-subset renderer to React nodes with HTML stripped. |
| AI output | Treated as untrusted: every ID, slot and value is validated in TypeScript before it is stored. |

## 11. Resilience and demo mode

`DEMO_FALLBACK=true` makes the whole app usable without partner keys or a reliable network, while live APIs are used whenever configured:

| Integration | Demo / failure behaviour |
| --- | --- |
| Vonage Verify | No SMS sent; code `123456` accepted; responses say `demo: true` and the UI shows a hint. |
| Vonage SMS | No SMS; the admin sees the temporary password to pass on. |
| Tavily | Built-in regulation summaries and official source links. |
| ClickHouse | Local JSONL mirror; also used automatically if ClickHouse is unreachable. |
| Gradium | Voice summary reports "unavailable". |
| Gemini | Retries with backoff; a failed photo is kept unclassified; a failed generation keeps the draft and offers a retry. |

Outside demo mode, missing Vonage configuration is a visible error rather than a silent bypass, because those calls guard sign-in and signatures.

## Evaluation

Code: [src/eval/](../src/eval/). Run it through `GET /api/pipeline/eval` or the CLI `src/eval/runEval.mjs` (see the README).

**Dataset:** three synthetic visits built from Reonic's demo data (three real transcripts, 48 photos), each with hand-written ground truth keyed by `"<segment> > <item title>"`:

- *Visit 1:* full PV + heat pump visit, 15 photos.
- *Visit 2:* a reference video playing in the background (an extra "speaker" whose claims must be ignored) and a photo with glare.
- *Visit 3:* PV postponed, a deliberately injected conflict (the photo shows concrete Frankfurt tiles while the homeowner says "clay pantiles"), and an underexposed photo.

macOS junk files are mixed into every visit.

**Deterministic checks** (12, no AI): junk filtering, short-ID round trips, five conditional-logic scenarios, and the Stage 3 assembly guards (invalid part IDs, evidence-free answers, readable-slot filtering).

**Metrics** (per visit, averaged):

| Metric | Definition |
| --- | --- |
| Precision | Filled answers that match the ground truth / all filled answers. |
| Recall | Ground-truth answers that were filled correctly / all ground-truth answers. |
| Hallucination rate | Answers filled where the ground truth says "missing" / all filled answers. |
| Fill rate | Share of fillable items that were filled. |
| Conflict recall | Injected conflicts detected as `conflict`. |
| Flag recall | Expected red-flag categories raised. |
| Speaker-role accuracy | Speakers assigned the right role. |
| Trap pass rate | Junk ignored, valid UUIDs and part IDs, `maxAttachments` respected, no display/signature items, verbatim quotes with correct speaker and time. |
| Overall | Weighted combination of the above. |

**Results** (gemini-3.8-flash, cached Stage 1): precision 100 %, recall 98.3 %, hallucination 0 %, traps 100 %, speaker roles 100 %, flags 100 %, conflict 1/1, **overall 99.5 %**. Repeated runs vary by about ±4 points. Remaining misses are conservative: for example "smart energy management" is left `missing` on two visits where the conversation only hints at it, which we prefer to a guess.

The in-app transcription was tested end to end with synthesised two-speaker audio: 40 s → 6 segments, both speakers told apart, text verbatim, in 11.7 s; 5 min (14.7 MB, Files API path) → all 54 segments in 28.5 s.

## 13. Performance

| Operation | Typical time |
| --- | --- |
| Report generation (15 photos + 1 h transcript) | ~1–3 min (default judge thinking); ~50 s with `GEMINI_THINKING_JUDGE=LOW` |
| Stage 1, per photo | a few seconds, 6 in parallel |
| Transcription | ~12 s for 40 s of audio; ~30 s for 5 min |
| Voice summary | a few seconds on first play, instant from cache afterwards |
| Page loads | server-rendered; the first request to a route in dev mode includes compilation |

## 14. Known limitations and next steps

- **Generation is synchronous** in the request (up to a few minutes). A job queue with progress events would scale better than the current timed progress display.
- **SQLite and local uploads** suit a single instance. A multi-instance deployment would need Postgres and object storage.
- **No homeowner reply channel.** We removed the "request the missing field from the homeowner by SMS" button because replies couldn't come back into the report (that needs a public inbound-SMS webhook). A homeowner upload link or inbound SMS would be the proper version.
- **Speaker labels in transcriptions** are generic ("Speaker 1/2"); roles are inferred later by Stage 2. Recording on Safari and mobile browsers is supported in code but was mainly tested on Chromium.
- **Evaluation set** is small (three visits); more real visits with ground truth would make the numbers more robust.
- **Legacy code:** `VoiceCopilotWidget.tsx` and `/api/integrations/voice` are no longer used by the UI (superseded by the Transcriptions feature) but are kept for reference.
