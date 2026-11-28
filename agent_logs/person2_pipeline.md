# Agent 2 Handoff Log — Core Gemini AI Pipeline & Eval (`src/lib/pipeline/`, `src/app/api/pipeline/`, `src/eval/`)

> **Handoff Protocol:**
> - Read `src/types/copilot.ts` and all 3 files in `agent_logs/` before starting a task.
> - ONLY Person 2 / Agent 2 edits this file. Never edit `person1_ui.md` or `person3_integrations.md`.
> - Before every commit, append a 5-bullet entry below with timestamp, pipeline modules/endpoints changed, Gemini model IDs used, and notes.

---

## [Initial Setup] — 2026-11-28
- **Status:** Ready for Person 2 (Core AI Pipeline & Synthetic Test Lead).
- **Owned Paths:** `src/lib/pipeline/**`, `src/app/api/pipeline/**`, `src/eval/**`.
- **Shared Contract:** `src/types/copilot.ts` and `src/types/checklist.types.ts` (read-only).
- **Critical Traps to Guard Against:**
  1. Filter out `__MACOSX` and `._*` files from uploaded/unzipped photos; classify strictly from pixels via Gemini Vision.
  2. Assign photos to exact `ImagePart.id` (`part.id`), not just `item.id`.
  3. Infer `Consultant` vs `Homeowner` speaker roles from `Speaker 1/2/3` labels before extracting claims.
  4. Never fill `Signature` (`locksSegment: true`), `Title`, or `Description` items; flag missing fields instead of hallucinating.
  5. Map UUIDs to temporary short IDs (`ITEM_1`, `PART_1`) before prompting Gemini, then map back in TypeScript.
- **Next Step:** Place Reonic's files (`checklist.types.ts`, `checklist.example.en.json`, `transcript-1/2/3.json`, clean unzipped images) into `src/types/` and `public/demo-data/`, then build Stages 1–4 + `POST /api/pipeline/run`.

---

## [4-stage Gemini pipeline + synthetic eval suite] — 2026-11-28 (branch `edin-1`)
- **Gemini:** `@google/genai` with `new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY })` (the `AQ.` key works on the plain Developer API; `vertexai: true` → 403, `gemini-2.5-*` → 404). Model `gemini-3.8-flash` for all stages (override `GEMINI_MODEL`). Every call is `responseMimeType: application/json` + `responseSchema`, with retries on 429/5xx, `MAX_TOKENS` and incomplete JSON (`geminiClient.generateStructured`). Thinking: Vision + Transcript `LOW`, judge = model default (A/B: default 99.0% / 177 s, MEDIUM 97.7%, LOW 95.4% / 51 s → set `GEMINI_THINKING_JUDGE=LOW` for a fast demo).
- **Stages (`src/lib/pipeline/`):** 1 `visionTriage.ts` (drops `__MACOSX`/`._*`/non-images, 6 concurrent, category + OCR + hazards + `hasGlare/isBlurry/tooDark/fingerOrShadow`; a failed photo is kept as `analysisFailed`) → 2 `transcriptAnalyzer.ts` (speaker roles incl. `ReferenceVideo` (claims from it are dropped); quotes re-anchored to be verbatim) → 3 `crossCheckMapper.ts` (ITEM_n / ITEM_n_Pk short IDs; **one judge call per block, run in parallel, plus a separate flags call**; deterministic `assembleRunResult` validates part IDs per item, demotes evidence-free answers to `missing`, picks clean shots for "readable" slots, auto-ticks "Photo quality check" from the photos assigned in that segment, prunes `conditionalAction`-hidden items, never emits Signature/Title/Description) → 4 `stage4Hooks.ts` (fallback regulation citations per flag category).
- **Endpoints / payloads:** `POST /api/pipeline/run` accepts **JSON** `{ checklistTemplate?, photos[{fileName,fileUrl?,base64?,mimeType?}], transcript?, voiceNotes?, visitId?, runId? }` **or Person 1's multipart** (`visitId?`, `checklist`, `transcript`, `voiceNotes?` as JSON strings, `photos` File[]); zod-validated (≤80 photos, ≤15 MB each). Returns `CopilotRunResult` + `meta {photosReceived, photosAnalyzed, photosIgnoredAsJunk, speakerRoles, claimsExtracted, timings}`. **@P1:** uploaded photos come back as `fileUrl: "upload://<fileName>"`, so map them to your object URLs by name; preset visits with no uploads use that visit's demo photos as real `/demo-data/images/...` URLs. `GET /api/pipeline/eval?visit=all|visit-N&stage1=catalog|live&mode=full|deterministic` returns scores + `analytics.{evalByVisit, fieldAccuracy, stageLatency}` in your `AnalyticsPayload` shapes (404 in production unless `ENABLE_EVAL_ROUTE=true`).
- **@P3 hook contract (HTTP, same origin, 8 s timeout, 404/501 = silent fallback):** `POST /api/integrations/regulations` `{ flags: PlannerFlag[] }` → `{ flags: PlannerFlag[] }` (only `regulationCheck` is taken over); `POST /api/integrations/telemetry` `{ runId, visitId?, stats, flags[{id,level,category,title}], itemStatusCounts, unassignedPhotoCount }` → any 2xx. No env vars added. On Node 22.11, `npm run dev` also needs `NODE_OPTIONS=--experimental-require-module` (Tailwind v4), not only `build`.
- **Eval (`src/eval/`):** `photo_catalog.json` (all 48 images), 3 synthetic visits `visits/visit-N/{visit.json, ground_truth.json}` (transcript + photo subset + macOS junk + glare/dark/blurry shots + distractors + an injected tile-type conflict in visit 3), `scorer.ts`, `deterministicChecks.ts` (12 no-Gemini checks), CLI `node src/eval/runEval.mjs [--visit visit-3] [--live] [--deterministic]` → `results/eval-report.json`. Last run (cached Stage 1): **precision 100%, recall 98.3%, hallucination 0%, traps 100%, speaker roles 100%, flags 100%, conflict 1/1, overall 99.5%**; LLM runs vary by about ±4 pts. **Known gaps:** live-Vision eval run only partly (multipart run on 4 photos was fine); "Meter cabinet number" left lenient (meter serial or a cabinet label? open question for Reonic); "smart energy management" is still conservatively `missing` on visits 1–2; a full pipeline run takes about 2–3 min.

---

## [Revert denis-2 merge + Node 22.11 launcher] — 2026-11-28 (branch `revert-denis-2`)
- **Why:** `main` after PR #5 (denis-2) didn't run. Denis's branch was cut before PR #4 (Faris-2), so it brought back `src/app/page.tsx` and the old client dashboard, which import `mockData.ts`/`LeftPanel.tsx` (deleted in Faris-2) → `Module not found: './mockData'` (HTTP 500 on `/`), and two pages claimed `/` (`page.tsx` vs `(app)/page.tsx`).
- **Revert:** `git revert -m 1 58768cc` (commit `aeb9621`, not a history rewrite). The code is identical to the Faris-2 merge `dd071bf`; Denis's redesign stays in history, to be rebased onto Faris-2 and reopened.
- **Launcher:** `scripts/next.mjs` + `package.json` `dev`/`build`/`start` → `node scripts/next.mjs <cmd>`. It adds `--experimental-require-module` (Tailwind v4 / ESM `magic-string`, needed below Node 22.12) and `--experimental-sqlite` (`node:sqlite` in `src/lib/server`, needed below Node 22.13) to `NODE_OPTIONS` only when needed. You no longer have to set `NODE_OPTIONS` by hand.
- **Pipeline/Gemini:** unchanged. Model `gemini-3.8-flash`, endpoints `POST /api/pipeline/run`, `GET /api/pipeline/eval` (both now behind Faris's `requireUser`, eval admin-only), stage-4 hooks `POST /api/integrations/{regulations,telemetry}`.
- **Verified:** `npm run typecheck` ✓, `npm run build` ✓ (31 routes), and `npm run dev` with `NODE_OPTIONS` empty: `/` → 307 to `/login`, `/login` → 200.
