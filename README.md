# Reonic Site Visit Copilot

**An AI copilot that turns a technical site visit (photos, the recorded conversation and a Reonic checklist) into a filled, evidence-backed, signed report.**

Built at Big Berlin Hack 2026 for the Reonic track, using Google Gemini, Vonage, Gradium, Tavily and ClickHouse, and scanned and hardened with Aikido Security ([how each partner technology is used](docs/PARTNERS.md)).

A solar-PV / heat-pump consultant visits a house, takes 30–80 photos and talks with the homeowner for an hour. Afterwards they normally spend a long time filling in a checklist with 100+ fields by hand. The copilot does the first pass:

1. **Upload** the visit photos, add the conversation (record it in the app or import a transcript) and pick a checklist.
2. **Generate.** A 4-stage Gemini pipeline classifies every photo from its pixels, works out who said what, cross-checks speech against photos, fills the checklist and flags risks with links to the regulation behind them.
3. **Review.** Every answer shows its evidence (the photo or the exact quote with speaker and timestamp). Conflicts and missing fields are highlighted; nothing is invented.
4. **Sign.** Consultant and customer sign with a one-time SMS code (Vonage Verify). The report locks and can be saved as a PDF.

---

## Contents

- [Features](#features)
- [Tech stack](#tech-stack)
- [Quick start](#quick-start)
- [Configuration](#configuration)
- [Using the app](#using-the-app)
- [Scripts](#scripts)
- [Project structure](#project-structure)
- [Evaluation](#evaluation)
- [Security](#security)
- [Further documentation](#further-documentation)

---

## Features

| Area | What it does |
| --- | --- |
| **AI checklist filling** | 4 modular Gemini stages with structured JSON output: Vision Triage → Transcript Extractor → Cross-Check & Schema Mapper → Regulations + Telemetry. Fills Radio, Checkbox, Freetext and Image items of any Reonic checklist, including photo slots (`imageParts`). |
| **Evidence for every answer** | Each filled item links to the photos and transcript quotes (speaker role, timestamp) it came from. The evidence inspector shows them side by side. |
| **No hallucination** | Answers without evidence are demoted to `missing`. Conflicts between speech and photos are marked `conflict` with a note. Signature, Title and Description items are never auto-filled. |
| **Conditional logic** | Reonic `conditionalAction` (show/hide on `partFilled`) is evaluated exactly, both in the pipeline and live in the UI as answers change. |
| **Planner red flags** | Risks such as an old meter cabinet, asbestos roofing or R290 clearance problems, each grounded with a regulation summary and source link (Tavily). |
| **Transcriptions** | Record the conversation in the browser; Gemini transcribes it into the same speaker-separated JSON format as Reonic's transcripts, with a title and summary. Saved per user and selectable when creating a report. |
| **Review & edit** | Autosaving edits, drag photos into slots, a "needs attention" filter, and an unassigned-photo tray. |
| **SMS-verified signatures** | Consultant and customer signatures confirmed with Vonage Verify codes. Signed sections lock; the report closes when all signatures are done. |
| **Reopen with audit trail** | A closed report can be reopened (owner or admin) with a reason and an SMS code. Signatures are removed and every sign, close and reopen event is kept in the report history. |
| **Voice summary** | A short spoken summary of the report (fields complete, conflicts, top risk), generated with Gradium text-to-speech. |
| **PDF export** | A clean, print-ready layout of the closed report (browser "Save as PDF"). |
| **Accounts & admin** | Password + SMS two-factor login, forced password change on first sign-in, lockout after failed attempts. Admins create users (temporary password by SMS) and see analytics. |
| **Analytics** | Report statistics from the app database and pipeline telemetry (runs, durations, fill rates, top red flags) from ClickHouse, limited to reports that still exist. |
| **UI** | Monochrome light/dark theme and full English/German interface, responsive from 360 px phones to desktop. |
| **Offline-safe demo mode** | `DEMO_FALLBACK=true` keeps every partner integration working without keys (SMS code `123456`, stub regulations, local telemetry file). |

## Tech stack

| Layer | Technology | Used for |
| --- | --- | --- |
| Framework | [Next.js 16](https://nextjs.org) (App Router, route handlers, server components) | Pages, API routes, server-side rendering |
| UI | [React 19](https://react.dev), [Tailwind CSS v4](https://tailwindcss.com), [lucide-react](https://lucide.dev) icons, Inter via `next/font` | Interface, theming, icons |
| Language | TypeScript 5 (strict) | Everything |
| Validation | [zod 4](https://zod.dev) | Every API request body and query |
| AI | [Google Gemini](https://ai.google.dev) via [`@google/genai`](https://www.npmjs.com/package/@google/genai) (model `gemini-3.8-flash`) | Photo classification, transcript analysis, checklist mapping, red flags, audio transcription |
| 2FA & SMS | [Vonage](https://developer.vonage.com) Verify v2 + SMS API (`@vonage/server-sdk`) | Login codes, signature codes, reopen codes, temporary-password SMS |
| Voice | [Gradium](https://gradium.ai) text-to-speech (REST) | Spoken report summary |
| Regulation search | [Tavily](https://tavily.com) (`@tavily/core`) | Grounding red flags in German/EU rules (VDE-AR-N 4100, TRGS 519, § 14a EnWG, EN 378) |
| Telemetry | [ClickHouse Cloud](https://clickhouse.com) (`@clickhouse/client`) | Pipeline run logging and analytics KPIs |
| Database | SQLite via Node's built-in `node:sqlite` | Users, sessions, reports, checklists, transcriptions, signatures, audit trail |
| Security | scrypt password hashing (`node:crypto`), httpOnly session cookies, nonce-based CSP | See [Security](#security) |
| Tooling | ESLint 9 (`eslint-config-next`), `tsc --noEmit` | Linting and type checking |

Full details of every external API and how it is called are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#partner-integrations).

## Quick start

### Prerequisites

- **Node.js 22.11 or newer** (22.13+ recommended). On 22.11–22.12 the npm scripts add the needed experimental flags automatically (see [scripts/next.mjs](scripts/next.mjs)).
- **npm** (comes with Node).
- A **Gemini API key** from [Google AI Studio](https://aistudio.google.com/apikey). It's the only key needed for the AI features; everything else can run in demo mode.
- Optional: Vonage, Gradium, Tavily and ClickHouse accounts for the live integrations.

### Install and run

```bash
git clone https://github.com/thebannana/SiteVisit.git
cd SiteVisit
npm install
cp .env.example .env.local      # Windows PowerShell: Copy-Item .env.example .env.local
```

Edit `.env.local`. The minimum for a local demo:

```dotenv
DEMO_FALLBACK=true              # no SMS is sent; every SMS code is 123456
GEMINI_API_KEY=your-gemini-key

# First admin account, created on first start
ADMIN_USERNAME=admin
ADMIN_EMAIL=admin@example.com
ADMIN_FIRST_NAME=Ada
ADMIN_LAST_NAME=Admin
ADMIN_PHONE=+4915100000000      # receives the SMS codes when demo mode is off
ADMIN_TEMP_PASSWORD=ChangeMe2026
```

Start the development server:

```bash
npm run dev
```

The terminal shows `✓ Ready` and keeps running; open **http://localhost:3000** in your browser. Stop the server with `Ctrl+C`.

### First sign-in

1. Sign in with `ADMIN_USERNAME` (or the email) and `ADMIN_TEMP_PASSWORD`.
2. Enter the SMS code. In demo mode it is **123456**; otherwise it is texted to `ADMIN_PHONE`.
3. Choose your own password (at least 10 characters, letters and numbers).

The admin account is created only when the database has no admin yet. The database lives in `./data/` (git-ignored); delete that folder to start over.

### Production build

```bash
npm run build
npm start
```

Serve it behind HTTPS in production: the session cookie is marked `Secure` and HSTS is sent when `NODE_ENV=production`.

## Configuration

All configuration is through environment variables in `.env.local` (never committed). [.env.example](.env.example) is the template.

| Variable | Required | Purpose |
| --- | --- | --- |
| `DEMO_FALLBACK` | – | `true` = offline-safe demo: no SMS is sent (codes are `123456`), Tavily returns stub citations, telemetry goes to a local file, voice summary is off. Set to `false` when live keys are configured. |
| `GEMINI_API_KEY` | **yes** | Google Gemini key for the pipeline and transcription. |
| `GEMINI_MODEL` | – | Override the model (default `gemini-3.8-flash`). |
| `GEMINI_THINKING_VISION` / `_TRANSCRIPT` / `_JUDGE` | – | Gemini thinking level per stage (`MINIMAL`…`HIGH`); `GEMINI_THINKING_JUDGE=LOW` makes generation ~3× faster at slightly lower accuracy. |
| `VONAGE_API_KEY`, `VONAGE_API_SECRET` | live SMS | Vonage SMS API (temporary-password texts). |
| `VONAGE_APPLICATION_ID`, `VONAGE_PRIVATE_KEY` | live 2FA | Vonage Verify v2 (JWT auth). `VONAGE_PRIVATE_KEY` is a path to the key file (default `./private.key`) or the inline PEM. |
| `VONAGE_FROM_NUMBER`, `VONAGE_VERIFY_BRAND` | – | SMS sender and the brand name shown in verification texts. |
| `GRADIUM_API_KEY` | live voice | Gradium text-to-speech for the spoken summary. |
| `GRADIUM_API_URL` / `GRADIUM_WS_URL`, `GRADIUM_VOICE_EN`, `GRADIUM_VOICE_DE` | – | Gradium endpoint and voice overrides. |
| `TAVILY_API_KEY` | live grounding | Tavily search for regulation citations. Without it, built-in citations are used. |
| `CLICKHOUSE_URL`, `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD`, `CLICKHOUSE_DATABASE` | live telemetry | ClickHouse Cloud. The database and tables are created automatically. Without it, runs are logged to `.clickhouse_fallback/`. |
| `ADMIN_USERNAME`, `ADMIN_EMAIL`, `ADMIN_FIRST_NAME`, `ADMIN_LAST_NAME`, `ADMIN_PHONE`, `ADMIN_TEMP_PASSWORD` | first start | Seeds the first admin account (phone in international format). |
| `APP_URL` | – | Public URL used in the temporary-password SMS (defaults to the request origin). |
| `SITEVISIT_DATA_DIR` | – | Where the SQLite database and uploads are stored (default `./data`). |
| `ENABLE_EVAL_ROUTE` | – | `true` enables `GET /api/pipeline/eval` in production (it is always available in development). |

## Using the app

| Screen | Path | What you do there |
| --- | --- | --- |
| Login | `/login` | Password, then SMS code; first sign-in also sets your own password. |
| Home | `/` | Start a new site visit, see your draft and closed counts, admin shortcuts. |
| New site visit | `/reports/new` | 4 steps: conversation (pick a recorded transcription or import a JSON transcript) → photos → checklist (standard, saved or import a new one) → name and generate. |
| Transcriptions | `/transcriptions` | Record a conversation (up to 30 min); read your transcriptions as a speaker-grouped conversation; download the JSON or use it in a new site visit. |
| My reports | `/reports` | Drafts and closed reports (admins see everyone's). |
| Report review | `/reports/:id` | Review and edit the filled checklist with evidence, red flags, voice summary, signing, reopening and history. |
| Print / PDF | `/reports/:id/print` | Print-ready closed report. |
| Users (admin) | `/admin/users` | Create users (temporary password by SMS), send new passwords. |
| Analytics (admin) | `/admin/analytics` | Report statistics and pipeline telemetry. |

**Try it with the demo data:** [public/demo-data/](public/demo-data/) contains Reonic's example checklist, three real visit transcripts and 48 visit photos. Import `transcript-1.json`, add some photos from `images/`, keep the standard checklist and generate.

Use the **EN / DE** switch and the **sun / moon** button in the top bar to change language and theme.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server on http://localhost:3000 (pass `-- -p 3001` for another port). |
| `npm run build` | Production build. |
| `npm start` | Serve the production build. |
| `npm run typecheck` | TypeScript check (`tsc --noEmit`). |
| `npm run lint` | ESLint. |
| `node src/eval/runEval.mjs` | Run the synthetic evaluation suite against a running dev server (see [Evaluation](#evaluation)). |

`dev`, `build` and `start` go through [scripts/next.mjs](scripts/next.mjs), which adds `--experimental-require-module` (Node < 22.12) and `--experimental-sqlite` (Node < 22.13) only when your Node version needs them.

## Project structure

```text
src/
├── app/
│   ├── (app)/                 # Signed-in pages: home, reports, transcriptions, admin
│   ├── login/                 # Sign-in page
│   ├── api/                   # Route handlers (see docs/API.md)
│   ├── layout.tsx             # Root layout: font, theme script (CSP nonce), providers
│   └── globals.css            # Design tokens (light/dark) and base styles
├── components/                # React UI (AppShell, ReportReview, ChecklistRenderer, …)
├── i18n/                      # EN/DE dictionary and server-side locale helpers
├── lib/
│   ├── pipeline/              # 4-stage Gemini pipeline
│   ├── integrations/          # Tavily and ClickHouse clients
│   ├── server/                # Database, sessions, reports, users, Vonage, Gradium, transcriptions
│   ├── reportTypes.ts         # Shapes shared by API and UI
│   └── format.ts, utils.ts
├── types/
│   ├── checklist.types.ts     # Reonic's official checklist schema (read-only)
│   └── copilot.ts             # Pipeline result contract (CopilotRunResult, PlannerFlag, …)
├── eval/                      # Synthetic visits, ground truth, scorer, CLI
└── proxy.ts                   # Per-request Content-Security-Policy with nonce
public/demo-data/              # Reonic example checklist, transcripts and photos
scripts/next.mjs               # Next.js launcher that adds Node flags when needed
docs/                          # API reference and architecture
agent_logs/                    # Development log per team member
```

## Evaluation

[src/eval/](src/eval/) holds a synthetic benchmark built from the demo data: three visits with hand-written ground truth, deliberately including macOS junk files, glare, dark and blurry photos, a reference-video speaker and an injected speech-vs-photo conflict.

The eval endpoint is admin-only. Start the dev server, sign in as an admin in the browser, copy the value of the `sv_session` cookie (DevTools → Application → Cookies), then:

```bash
export EVAL_SESSION=<cookie value>           # PowerShell: $env:EVAL_SESSION="<cookie value>"
node src/eval/runEval.mjs                    # all visits, cached photo analysis
node src/eval/runEval.mjs --visit visit-3    # one visit
node src/eval/runEval.mjs --live             # re-run Gemini Vision on every photo
node src/eval/runEval.mjs --deterministic    # only the 12 checks that need no AI
```

Results are written to `src/eval/results/eval-report.json`.

Last full run (`gemini-3.8-flash`, cached Stage 1):

| Metric | Result |
| --- | --- |
| Precision (filled answers that are correct) | 100 % |
| Recall (ground-truth answers that were filled) | 98.3 % |
| Hallucination rate | 0 % |
| Reonic traps passed (junk files, part IDs, display items, verbatim quotes) | 100 % |
| Speaker-role accuracy | 100 % |
| Red-flag recall | 100 % |
| Injected conflict detected | 1 / 1 |
| **Overall weighted score** | **99.5 %** |

LLM runs vary by roughly ±4 points. Method and metric definitions: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#evaluation).

## Security

- **Accounts:** scrypt-hashed passwords, password + SMS code on every sign-in, 5 failed attempts → 15-minute lockout, temporary passwords expire after 24 h and must be replaced at first sign-in.
- **Sessions:** random token in an httpOnly, SameSite=Lax cookie (Secure in production); only its SHA-256 hash is stored. 12-hour sessions.
- **Authorization:** every API route checks the session; users only see their own reports and transcriptions; admin routes require the admin role. Photos are served through an access-checked route, never as public files.
- **Input validation:** zod schemas on every request; file type and size limits on uploads.
- **Headers:** nonce-based Content-Security-Policy on every page (no inline scripts without the nonce), `default-src 'none'` on API responses, `X-Frame-Options: DENY`, `nosniff`, strict referrer policy, Permissions-Policy (microphone only), HSTS in production.
- **Secrets:** read only from environment variables; `.env*`, `*.key` and `*.pem` are git-ignored.
- **Signatures:** never filled by AI; each one needs a fresh SMS code with an attempt limit and expiry, and is recorded with signer name, time and masked phone in an audit trail.

More in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#security).

## Further documentation

- [docs/PARTNERS.md](docs/PARTNERS.md): how each technology partner's side challenge was addressed (Gemini, Aikido, Vonage, Gradium, Tavily, ClickHouse).
- [docs/API.md](docs/API.md): every API endpoint with request, response and errors.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): system design, the AI pipeline in detail, data model, flows, partner integrations, security, evaluation and known limitations.
- [AGENT_INSTRUCTIONS.md](AGENT_INSTRUCTIONS.md): the team's working rules and the Reonic domain rules ("the 4 traps").
- [agent_logs/](agent_logs/): development log per team member.
