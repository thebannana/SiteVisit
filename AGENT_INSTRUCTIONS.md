# Shared Instructions for All 3 Antigravity Agents (`Reonic Site Visit Copilot`)

> **Read this file, `src/types/checklist.types.ts`, `src/types/copilot.ts`, and all 3 files in `agent_logs/` before writing any code.**

---

## 1. Mission & Architecture Rules
We are building **Reonic Site Visit Copilot** (Next.js 15 App Router + TypeScript + Tailwind CSS v4) for the Reonic Track + 6 Partner Prizes (Google Gemini, Aikido Security, Vonage, Gradium, Tavily, ClickHouse).

- **Multi-step AI pipeline (MANDATORY):** Never collapse the pipeline into one giant prompt. Each stage (`Vision Triage` -> `Transcript Extractor` -> `Cross-Check & Schema Mapper` -> `Tavily + ClickHouse`) must be modular with structured JSON outputs (`@google/genai`).
- **Schema-first:** Everything renders and validates against Reonic's official [src/types/checklist.types.ts](src/types/checklist.types.ts) and our shared contract [src/types/copilot.ts](src/types/copilot.ts).

---

## 2. Strict Folder Ownership (Zero Merge Conflicts)

Never modify files outside your assigned directories without explicit team agreement on `main`:

| Role | Owned Paths (Read/Write) | Read-Only Dependencies |
| --- | --- | --- |
| **Person 1 — Frontend & UX** | `src/components/**` *(except `VoiceCopilotWidget.tsx`)*, `src/app/page.tsx`, `agent_logs/person1_ui.md` | `src/types/*`, `public/demo-data/*`, `src/components/VoiceCopilotWidget.tsx` |
| **Person 2 — Core AI Pipeline & Eval** | `src/lib/pipeline/**`, `src/app/api/pipeline/**`, `src/eval/**`, `agent_logs/person2_pipeline.md` | `src/types/*`, `public/demo-data/*`, `src/lib/integrations/*` |
| **Person 3 — Partner Integrations & Security** | `src/lib/integrations/**`, `src/app/api/integrations/**`, `src/components/VoiceCopilotWidget.tsx`, `.env.example`, `agent_logs/person3_integrations.md` | `src/types/*`, `src/lib/utils.ts` |

**Locked Shared Files (DO NOT EDIT on feature branches):**
- `src/types/checklist.types.ts` (Reonic official schema — permanently read-only)
- `src/types/copilot.ts` (Shared API/UI contract — only change via coordinated `main` merge)
- `package.json` / `tsconfig.json` / `src/app/layout.tsx` (coordinate before changing)

---

## 3. Mandatory Handoff & Git Protocol
1. **Fresh clone bootstrap (first time on a teammate's machine):**
   - Run `npm install` (required because `node_modules/` is gitignored).
   - Obtain `.env.local` and `private.key` out-of-band (Slack/WhatsApp/AirDrop) and place them in the repo root.
   - Verify baseline: `npm run typecheck` and `npm run lint` must pass.
2. **Branching:** Never commit directly to `main`. Create a role branch (`p1/...`, `p2/...`, `p3/...`) and merge into `main` roughly every 90 minutes.
3. **Handoff logging:** Before every commit, append a concise 5-bullet update **only to your own** `agent_logs/personX_*.md` file (timestamp, files/endpoints changed, payload/prop contracts, env vars, known gaps). Never edit the other two teammates' log files.
4. **Pull sync:** After pulling `main`, read all 3 files in `agent_logs/` before resuming work.

---

## 4. Non-Negotiable Reonic Domain Rules (The 4 Traps)
1. **Trap 1 — Random filenames & macOS junk:** Always ignore `__MACOSX/` paths and filenames starting with `._`. Classify images strictly from pixels using Gemini Vision, never from filenames.
2. **Trap 2 — Sub-slots (`parts`):** `Image`, `Radio`, and `Checkbox` items have `parts[]`. Photos must be assigned to exact `ImagePart.id` slots (`imageParts[part.id]`), and `Radio`/`Checkbox` answers must return `part.id`s.
3. **Trap 3 — Unlabeled speakers:** Transcripts only label `"Speaker 1"`, `"Speaker 2"`, `"Speaker 3"`. Infer speaker roles (`Consultant` vs `Homeowner`) first so consultant measurements/identifications outweigh rough homeowner guesses, and flag conflicts (`status: "conflict"`) when speech contradicts photos.
4. **Trap 4 — `Signature` & display items:** Leave `Signature` (`locksSegment: true`), `Title`, `Description`, and `h360Installation` display-only items unfilled (`Signature` is reserved for human sign-off + Vonage 2FA). Never invent missing data—mark `status: "missing"` with a polite `missingPrompt`.
5. **UUID safety & conditionals:** Map long UUIDs to temporary short IDs (`ITEM_1`, `PART_1`) before prompting Gemini, then map back in TypeScript. Evaluate `conditionalAction` (`show`/`hide` with `partFilled`) accurately.

---

## 5. Security, Resilience & Build Standards (Aikido + Hackathon Reliability)
- **Zero secrets in Git:** Never hardcode API keys or commit `.env`, `.env.local`, `private.key`, or `*.key`/`*.pem`. Always read secrets from `process.env.*`.
- **Input validation:** Validate all API route inputs with `zod`. Avoid `eval`, `Function()`, or unsafe `dangerouslySetInnerHTML`.
- **Dynamic phone numbers:** Never hardcode consultant/homeowner phone numbers in `.env` or backend routes — always accept recipient phone numbers dynamically from the request payload / UI.
- **Resilient fallback (`DEMO_FALLBACK`):** Every external partner integration (Tavily, Vonage, Gradium, ClickHouse) must degrade gracefully if a key is missing or venue Wi-Fi drops, while using live APIs whenever configured.
- **Node `v22.11.0` build note:** On Node `<22.12.0`, Tailwind v4's `@tailwindcss/node` requires `NODE_OPTIONS="--experimental-require-module"` for `npm run build` (`next build`). `npm run typecheck` and `npm run lint` run normally without flags.
