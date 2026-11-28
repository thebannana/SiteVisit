# Agent 1 Handoff Log — Frontend & UX (`src/components/`, `src/app/page.tsx`)

> **Handoff Protocol:**
> - Read `src/types/copilot.ts` and all 3 files in `agent_logs/` before starting a task.
> - ONLY Person 1 / Agent 1 edits this file. Never edit `person2_pipeline.md` or `person3_integrations.md`.
> - Before every commit, append a 5-bullet entry below with timestamp, components changed, expected API contracts, and notes.

---

## [Initial Setup] — 2026-11-28
- **Status:** Ready for Person 1 (Frontend Architect & UX Lead).
- **Owned Paths:** `src/components/**`, `src/app/page.tsx` (excluding `src/components/VoiceCopilotWidget.tsx` owned by Person 3).
- **Shared Contract:** `src/types/copilot.ts` and `src/types/checklist.types.ts` (read-only).
- **Expected Endpoints:**
  - `POST /api/pipeline/run` (Person 2) -> returns `CopilotRunResult`
  - `POST /api/integrations/2fa/start` & `/verify` (Person 3) -> Vonage Verify OTP flow for `Signature` (`locksSegment: true`)
  - `POST /api/integrations/sms` (Person 3) -> Vonage homeowner follow-up SMS
  - `GET /api/integrations/analytics` (Person 3) -> ClickHouse KPIs & eval metrics
- **Next Step:** Build `src/components/mockData.ts` matching `checklist.example.en.json` and the 3-panel UI + Benchmark & Analytics tab.

## [3-panel dashboard + Analytics tab] — 2026-11-28 (branch `Faris-1`)
- **Built:** `src/app/page.tsx` → `CopilotDashboard` (tabs "Site Visit Copilot" / "Benchmark & Analytics"). New in `src/components/`: `mockData.ts`, `checklistLogic.ts` (ConditionalAction `show`/`hide` + `partFilled` evaluation; parts of hidden items count as unfilled), `ChecklistRenderer.tsx` (Title, Description, Radio incl. `isDropdown`, Checkbox, Freetext, Image per-`ImagePart` slots, Signature with `locksSegment`; block/segment colours), `LeftPanel.tsx`, `RightPanel.tsx`, `SignatureLockModal.tsx`, `AnalyticsTab.tsx`, `StatusBadge.tsx`, `MiniMarkdown.tsx` (safe bold/italic/`<mark>`, no innerHTML), `api.ts`.
- **API contracts the UI calls (please match or tell me):**
  - `POST /api/pipeline/run` (P2): **multipart FormData** `visitId?`, `checklist` (JSON string), `transcript` (JSON string), `photos` (File[]); expects a `CopilotRunResult` JSON body.
  - `POST /api/integrations/2fa/start` (P3): `{ phoneNumber: "+49…" }` → `{ requestId }`. `POST /api/integrations/2fa/verify`: `{ requestId, code }` → `{ verified: boolean, error? }`.
  - `POST /api/integrations/sms` (P3): `{ to: "+49…", message, itemId, runId? }` → `{ messageId? }`. Error bodies: `{ error: string }` with non-2xx are shown to the user.
  - `GET /api/integrations/analytics` (P3): shape `AnalyticsPayload` in `mockData.ts` (`kpis`, `stageLatency[]`, `evalByVisit[]`, `fieldAccuracy[]`, `recentRuns[]`); partial payloads are merged over the mock.
- **Fallback behaviour:** a network error or a 404/501 from any route → labelled demo fallback (mock run result per preset visit, "Queued (demo)" SMS, 2FA accepts any 4–6 digit code with a visible banner). Phone numbers are always entered in the UI and never hardcoded. Human edits/photo drops set `status: "verified"`, `confidence: 1`.
- **Demo data notes:** the mock adds 3 `show` conditions to the template on the UI side only (solar-thermal photos, existing-PV details, scaffolding photos) to exercise conditional logic. The raw checklist sent to the pipeline is unchanged. Visit 1 (Becker) is fully hand-labelled with real transcript segment indices and photos. Visits 2/3 are partial (unlabelled items → `missing`). Tavily citations in the mock flags are real public URLs but were not fetched live.
- **Known gaps / next:** `VoiceCopilotWidget` slot is a placeholder (`VoiceWidgetPlaceholder` in `LeftPanel.tsx`). P3: once `src/components/VoiceCopilotWidget.tsx` exists, I'll swap it in via the `voiceSlot` prop (tell me its props). Not yet done: mobile layout below ~1000 px and persisting edits across reloads. `.claude/launch.json` and the `package-lock.json` changes from `npm install` (platform wasm entries) are local only and not committed.
