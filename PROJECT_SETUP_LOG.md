# Reonic Site Visit Copilot — Project Setup Log & Next Steps

**Date:** 2026-11-28  
**Repository:** `https://github.com/thebannana/SiteVisit` (branch `main`)  
**Workspace:** `c:\Users\etaba\SiteVisit`

---

## 1. What Has Been Done (Completed Setup)

### 1.1 Next.js 15 + TypeScript + Tailwind CSS Monorepo
- Scaffolded **Next.js `15.5.29`** (App Router, `src/` directory, `@/*` import alias) with **React `19.1.0`**, **TypeScript `^5`**, **Tailwind CSS v4** (`@tailwindcss/postcss`), and **ESLint `^9`**.
- Updated [src/app/layout.tsx](src/app/layout.tsx) and [src/app/globals.css](src/app/globals.css) to:
  - Set application metadata (`Reonic Site Visit Copilot`).
  - Use system sans/mono font stacks instead of `next/font/google`, so builds never fail when offline or on restricted venue Wi-Fi.
- Updated [package.json](package.json) scripts:
  - `dev`: `next dev`
  - `build`: `next build`
  - `start`: `next start`
  - `lint`: `eslint`
  - `typecheck`: `tsc --noEmit`

### 1.2 Installed Dependencies
Installed all core and partner SDK packages in `package.json`:
- **AI / Validation:** `@google/genai` (`^3.6.1`), `zod` (`^4.6.7`)
- **Partner Integrations:** `@vonage/server-sdk` (`^3.31.1`), `@tavily/core` (`^1.1.0`), `@clickhouse/client` (`^1.25.0`)
- **UI & Styling Utilities:** `lucide-react` (`^1.83.0`), `clsx` (`^2.1.1`), `tailwind-merge` (`^3.7.1`) + added `cn()` helper in [src/lib/utils.ts](src/lib/utils.ts)

### 1.3 Multi-Agent Folder Ownership & Shared Contracts
Created the lock-free folder structure and handoff logs so all 3 teammates and their Antigravity agents can work in parallel without merge conflicts:

- **Agent Handoff Logs (`agent_logs/`):**
  - [agent_logs/person1_ui.md](agent_logs/person1_ui.md) — Owned by Person 1 (Frontend & UX)
  - [agent_logs/person2_pipeline.md](agent_logs/person2_pipeline.md) — Owned by Person 2 (Gemini Pipeline & Eval)
  - [agent_logs/person3_integrations.md](agent_logs/person3_integrations.md) — Owned by Person 3 (Partner Integrations & Security)
- **Shared TypeScript Contracts (`src/types/`):**
  - [src/types/copilot.ts](src/types/copilot.ts) — Exact shared JSON contract (`ItemStatus`, `EvidenceRef`, `FilledItemResult`, `PlannerFlag`, `CopilotRunResult`).
  - [src/types/checklist.types.ts](src/types/checklist.types.ts) — Reonic's official TypeScript schema (`260` lines, **read-only**).
- **Role-Owned Code Directories:**
  - `src/components/` & `src/app/page.tsx` (Person 1; except `src/components/VoiceCopilotWidget.tsx` for Person 3)
  - `src/lib/pipeline/`, `src/app/api/pipeline/`, `src/eval/` (Person 2)
  - `src/lib/integrations/`, `src/app/api/integrations/` (Person 3)
  - `public/demo-data/` (contains `checklist.example.en.json`, `transcript-1/2/3.json`, and 48 clean `.jpeg` images in `images/`)

### 1.4 Security & Environment Setup
- Updated [.gitignore](.gitignore) to ignore `.env*` (keeping `!.env.example`), `*.key` / `*.pem` (protecting `private.key`), and macOS zip artifacts (`__MACOSX/`, `._*`).
- Created [.env.example](.env.example) with blank placeholders for Gemini, Vonage (with `VONAGE_PRIVATE_KEY=./private.key` and dynamic recipient numbers), Gradium, Tavily, and ClickHouse (`DEMO_FALLBACK=true`).
- Created [AGENT_INSTRUCTIONS.md](AGENT_INSTRUCTIONS.md) as the shared operating guide for all 3 Antigravity agents.

### 1.5 Baseline Verification
- `npm run typecheck` (`tsc --noEmit`): **Passed**
- `npm run lint` (`eslint`): **Passed**
- `npm run build` (`next build` with `NODE_OPTIONS="--experimental-require-module"` on Node `v22.11.0`): **Passed**

> **Environment Note (Node `v22.11.0`):** `@tailwindcss/node` uses `require()` on ESM (`magic-string`), which became unflagged in Node `v22.12.0+`. On this machine's Node `v22.11.0`, either upgrade Node to `>=22.13` (recommended) or prefix `next build` with `NODE_OPTIONS=--experimental-require-module`.

---

## 2. Next Steps (In Priority Order)

### Step 1: Drop In Reonic's Hackathon Files — DONE
1. [x] Replaced [src/types/checklist.types.ts](src/types/checklist.types.ts) with Reonic's exact `checklist.types.ts` file.
2. [x] Copied `checklist.example.en.json`, `transcript-1.json`, `transcript-2.json`, and `transcript-3.json` into `public/demo-data/`.
3. [x] Unzipped clean images into `public/demo-data/images/` (48 `.jpeg` files, zero `__MACOSX` or `._*` junk).

### Step 2: Push `main` & Connect Aikido Security (Immediate)
1. Confirm in Fork that **neither `.env.local` nor `private.key`** appears in the changes list.
2. Commit and push `main` to `https://github.com/thebannana/SiteVisit`.
3. Connect the GitHub repo to **Aikido Security** so dependency, SAST, and secret scanning are active from Commit #1.
4. Teammates pull/clone `main`, run `npm install`, copy `.env.local` + `private.key` out-of-band, and create role branches (`p1/...`, `p2/...`, `p3/...`).

### Step 3: Execute Parallel Sprint 1 (Hours 0.5 – 3.5)
- **Person 1 (Frontend & UX):**
  - Build `src/components/mockData.ts` matching `checklist.example.en.json` and `src/types/copilot.ts`.
  - Build the 3-panel Workspace (`Visit Ingestion`, `Interactive Checklist Renderer` with `ConditionalAction` & `ImagePart` slots, `Evidence Drawer` + `Planner Red-Flags`) and the `Benchmark & Analytics` tab.
- **Person 2 (Gemini Pipeline & Eval):**
  - Run a one-off Gemini Vision catalog script in `src/eval/` to label all 48 random-named photos into `photo_catalog.json`.
  - Build Stage 1 (`src/lib/pipeline/visionTriage.ts`), Stage 2 (`src/lib/pipeline/transcriptAnalyzer.ts` with Consultant vs. Homeowner role inference), Stage 3 (`src/lib/pipeline/crossCheckMapper.ts` with short-ID UUID mapping, `part.id` assignment, photo quality auto-checks, and conflict detection), and expose `POST /api/pipeline/run`.
- **Person 3 (Partner Integrations & Security):**
  - Build `src/lib/integrations/tavily.ts` (`enrichFlagsWithTavily`) with `DEMO_FALLBACK`.
  - Build Vonage 2FA (`/api/integrations/2fa/start` & `/verify`) and homeowner SMS (`/api/integrations/sms`).
  - Build Gradium Realtime Voice (`src/components/VoiceCopilotWidget.tsx` + `/api/integrations/voice/*`).
  - Build ClickHouse telemetry & benchmark store (`src/lib/integrations/clickhouse.ts` + `GET /api/integrations/analytics`) with a local JSON fallback.

### Step 4: Merge Sync #1 (At ~90 Minutes)
- Merge `p1/*`, `p2/*`, and `p3/*` into `main` via Fork.
- Each teammate appends their handoff note to their own `agent_logs/personX_*.md` file before committing, and reads all 3 log files after pulling `main`.
