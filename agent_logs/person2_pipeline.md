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
