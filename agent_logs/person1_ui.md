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

## [Accounts, saved reports, stepper, review, history, admin] — 2026-11-28 (branch `Faris-2`)
- **Built (approved by the team lead to cross folder ownership):** login with password + Vonage SMS code; admin creates users who get a temporary password by SMS and must set their own on first sign-in; reports are saved (draft → closed once every visible Signature item is SMS-signed; closed = read-only + print/PDF view). Pages: `/login`, `/` (home), `/reports/new` (stepper: conversation → photos → checklist → generate), `/reports/[id]` (review/edit/sign), `/reports` (drafts/closed history), `/reports/[id]/print`, `/admin/users`, `/admin/analytics`. Demo presets, `mockData.ts`, `CopilotDashboard`, `LeftPanel`, `SignatureLockModal`, `AnalyticsTab` removed.
- **Storage:** new `src/lib/server/*` (`db.ts` uses Node's built-in `node:sqlite` → `data/sitevisit.db`, photos in `data/uploads/<reportId>/`, both git-ignored). Needs Node ≥ 22.13. Passwords: scrypt + salt. Sessions: random token in an httpOnly cookie, SHA-256 in the DB, stages `otp` → `set_password` → `active`. Lockout after 5 wrong passwords (15 min) and 5 wrong codes.
- **API contracts:** `POST /api/auth/{login,verify,set-password,logout}`; `GET/POST /api/admin/users`, `POST /api/admin/users/:id/reset`, `GET /api/admin/stats`; `GET/POST /api/checklists`; `GET/POST /api/reports`, `GET/PATCH/DELETE /api/reports/:id` (PATCH `{changes:{[itemId]:{value?|imageParts?}}}`, server validates part ids, own photo URLs, locked sections), `POST /api/reports/:id/generate` (calls `runSiteVisitPipeline` directly with `enrichFlagsWithTavily` + `logRunResult` hooks), `POST /api/reports/:id/photos`, `GET /api/reports/:id/photos/:name`, `POST /api/reports/:id/sign/{start,verify}`.
- **Touched teammates' files (small):** every handler in `src/app/api/integrations/**` and `src/app/api/pipeline/**` now starts with `requireUser()` (analytics GET + pipeline eval = admin only). Fixed pre-existing type errors: `verify2.checkRequest` → `checkCode` (live 2FA verify was broken), Vonage `Channels` type, `z.record` (zod v4), ClickHouse `json<Row>()`; ClickHouse now creates its database if missing (it never existed, so all runs went to the local file) and uses `command()` for DDL. `RightPanel` SMS body now matches the SMS route (`{phone, missingItems, visitId}`).
- **Env / gaps:** new `ADMIN_USERNAME/EMAIL/FIRST_NAME/LAST_NAME/PHONE/TEMP_PASSWORD` (first admin, seeded once) and optional `APP_URL`. Auth demo mode only when `DEMO_FALLBACK=true` (code 123456, temp password shown to admin). Gaps: Vonage trial accounts only text whitelisted numbers; generation runs inside the request (~3 min); the voice widget's notes are sent as `voiceNotes`, not a full transcript.

## [Subframe x iOS Monochrome Redesign + Light/Dark + EN/DE] — 2026-11-28
- **Theme & i18n:** Added monochrome light + `.dark` CSS custom properties in `src/app/globals.css`, `Inter` font in `src/app/layout.tsx`, `src/components/theme.tsx` (`ThemeProvider`, `useTheme`), and `src/components/i18n.tsx` (`I18nProvider`, `useI18n` with full `en` / `de` dictionaries + `Intl` date/relative formatting).
- **New Screens & Store:** Created `src/components/entriesStore.ts` (typed `Entry` + `localStorage` persistence), `src/components/AuthLoginView.tsx` (split-screen login/signup + 6-box SMS 2FA via `/api/integrations/2fa/{start,verify}`), `src/components/AppShell.tsx` (responsive sidebar/rail/drawer + translucent sticky top bar), `src/components/DashboardHomeView.tsx`, `src/components/ImportWizardView.tsx` (+ `ImportFileModal`), `src/components/PreviewEditView.tsx` (stacked cards, sticky summary/mobile bar, unsaved-changes guard, read-only toggle), `src/components/HistoryView.tsx` (filters, pagination, mobile overflow sheet), and `src/components/SettingsView.tsx`.
- **Restyled & Wired:** Updated `src/app/page.tsx` (hydrated auth gate), `src/components/CopilotDashboard.tsx`, `src/components/StatusBadge.tsx`, `src/components/SignatureLockModal.tsx` (6-box OTP + `{ phone }` / `{ granted }` alignment), `src/components/RightPanel.tsx` (`HomeownerSms` aligned to `{ phone, missingItems, visitId }`), `src/components/ChecklistRenderer.tsx`, and `src/components/AnalyticsTab.tsx`.
- **Untouched:** `src/types/*`, `src/lib/*`, `src/app/api/*`, and `src/components/VoiceCopilotWidget.tsx`.
- **TODOs / Gaps:** Email/password auth, server-side `/api/entries` CRUD, and per-file async job status remain client-side (`localStorage`) with `// TODO` markers.
