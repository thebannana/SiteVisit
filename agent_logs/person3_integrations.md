# Agent 3 Handoff Log — Partner Integrations & Security (`src/lib/integrations/`, `src/app/api/integrations/`, `src/components/VoiceCopilotWidget.tsx`)

> **Handoff Protocol:**
> - Read `src/types/copilot.ts` and all 3 files in `agent_logs/` before starting a task.
> - ONLY Person 3 / Agent 3 edits this file. Never edit `person1_ui.md` or `person2_pipeline.md`.
> - Before every commit, append a 5-bullet entry below with timestamp, endpoints/helpers changed, env vars added to `.env.example`, and integration notes.

---

## [Initial Setup] — 2026-11-28
- **Status:** Ready for Person 3 (Partner Integrations, Voice, Analytics & Security Lead).
- **Owned Paths:** `src/lib/integrations/**`, `src/app/api/integrations/**`, `src/components/VoiceCopilotWidget.tsx`, `.env.example`.
- **Shared Contract:** `src/types/copilot.ts` (read-only).
- **Security Rules (Aikido & Gemini):**
  - Never hardcode secrets or commit `.env` / `.env.local`.
  - Validate all request payloads with `zod`.
  - Provide clean `DEMO_FALLBACK` behavior when API keys are absent or offline.
- **Next Step:** Connect GitHub repo to Aikido Security, implement Tavily regulatory lookup, Vonage Verify 2FA + SMS routes, Gradium Realtime Voice widget, and ClickHouse telemetry/analytics.

---

## [2026-11-28T16:52–17:10 CET] — All 4 Partner Integrations Implemented

### Files Created
| File | Description |
|------|-------------|
| `src/lib/integrations/tavily.ts` | Tavily regulatory grounding helper |
| `src/app/api/integrations/2fa/start/route.ts` | Vonage Verify v2 OTP start |
| `src/app/api/integrations/2fa/verify/route.ts` | Vonage Verify v2 OTP check |
| `src/app/api/integrations/sms/route.ts` | Vonage SMS homeowner follow-up |
| `src/app/api/integrations/voice/route.ts` | Gradium voice session + NLU |
| `src/lib/integrations/clickhouse.ts` | ClickHouse telemetry & KPI store |
| `src/app/api/integrations/analytics/route.ts` | Analytics REST API (GET KPIs, POST run) |
| `src/components/VoiceCopilotWidget.tsx` | React voice copilot widget |
| `.env.example` | Updated with all 5 integration env var blocks |

---

### 1. Tavily Regulatory Grounding

**Export:** `enrichFlagsWithTavily(flags: PlannerFlag[]): Promise<PlannerFlag[]>`

**Location:** `src/lib/integrations/tavily.ts`

**Behaviour:**
- Queries Tavily `searchDepth: "advanced"` for each unresolved `PlannerFlag` using category-specific German/EU queries.
- `includeDomains`: `baua.de, vde.com, bundesnetzagentur.de, gesetze-im-internet.de, bdh-koeln.de`
- Populates `flag.regulationCheck.{ summary, sourceTitle, sourceUrl }`
- Skips flags that already have `regulationCheck` populated.
- Processes flags **concurrently** with `Promise.all`.
- Graceful degradation on any network error → German-language stub objects.

**Category → Query mapping:**
| Category | Regulation |
|----------|-----------|
| `asbestos` | TRGS 519 |
| `grid_rules` | § 14a EnWG |
| `heating` | R290 EN 378 1m Clearance |
| `meter_cabinet` | VDE-AR-N 4100 |
| `dimensions` | DIN VDE 0100-712 |

**DEMO_FALLBACK:** Returns flags with German-language stub `regulationCheck` when `DEMO_FALLBACK=true` or `TAVILY_API_KEY` is unset.

**Env vars:** `TAVILY_API_KEY`, `DEMO_FALLBACK`

---

### 2. Vonage Verify v2 2FA + Dynamic SMS

#### `POST /api/integrations/2fa/start`

**Auth:** JWT (`VONAGE_APPLICATION_ID` + `VONAGE_PRIVATE_KEY`)  
**Private key resolution order:** file path → inline PEM with `\n` normalisation  
**Input (zod-validated):**
```json
{ "phone": "+49XXXXXXXXXX" }
```
**Output:**
```json
{ "requestId": "uuid-or-demo-string" }
```
**Notes:** `codeLength: 6`, channel `SMS`. Phone number is **always** dynamic from request body — never hardcoded.

#### `POST /api/integrations/2fa/verify`

**Input:**
```json
{ "requestId": "...", "code": "123456" }
```
**Output:**
```json
{ "granted": true, "signedAt": "2026-11-28T17:00:00.000Z" }
```
**DEMO_FALLBACK:** Code `123456` always grants access; demo `requestId`s (prefix `demo-`) bypass Vonage.

#### `POST /api/integrations/sms`

**Auth:** Key/Secret (`VONAGE_API_KEY` + `VONAGE_API_SECRET`)  
**Input:**
```json
{
  "phone": "+49176...",
  "missingItems": ["Zählerschrankfoto", "Dachmaße"],
  "visitId": "run-abc123"
}
```
**Output:**
```json
{ "sent": true, "messageId": "vonage-msg-id" }
```
**SMS body:** German-language homeowner prompt, max 10 items listed, branded "Reonic-Team".

**Env vars:** `VONAGE_API_KEY`, `VONAGE_API_SECRET`, `VONAGE_APPLICATION_ID`, `VONAGE_PRIVATE_KEY`, `VONAGE_FROM_NUMBER`, `VONAGE_VERIFY_BRAND`

---

### 3. Gradium Realtime Voice Copilot

#### `GET /api/integrations/voice`

Returns session config for the React widget:
```json
{ "wsUrl": "wss://...", "token": "...", "expiresInSeconds": 3600, "demo": false }
```

#### `POST /api/integrations/voice`

**Input:**
```json
{
  "transcript": "Was fehlt noch?",
  "missingItems": ["Zählerschrankfoto"],
  "intent": "question",
  "timestamp": "2026-11-28T17:00:00.000Z"
}
```
**Output (question):**
```json
{ "intent": "question", "spokenReply": "Sie haben noch 1 offenes Feld: ...", "voiceNotes": [] }
```
**Output (note):**
```json
{ "intent": "note", "spokenReply": null, "voiceNotes": [{ "type": "voice_note", "timestamp": "...", "quote": "..." }] }
```

#### `src/components/VoiceCopilotWidget.tsx`

**Props:**
```ts
interface VoiceCopilotWidgetProps {
  missingItems?: string[];
  onVoiceNote?: (note: VoiceNote) => void;
  className?: string;
}
```
**Features:**
- MediaRecorder API (audio/webm;codecs=opus)  
- Best-effort Web Speech API (Chrome/Edge) for in-browser STT  
- Intent toggle: **Notiz** (note) / **Frage** (question)  
- Spoken replies via `window.speechSynthesis` (de-DE)  
- Captured notes list with timestamps  
- 30s hard recording cap  
- Accessible: `role="radiogroup"`, `aria-label`, `aria-live` regions  
- DEMO badge shown when running without live Gradium keys  

**Env vars:** `GRADIUM_API_KEY`, `GRADIUM_WS_URL`

---

### 4. ClickHouse Telemetry & Eval Store

#### `src/lib/integrations/clickhouse.ts`

**Exports:**

| Function | Signature | Description |
|----------|-----------|-------------|
| `logRunResult` | `(result: CopilotRunResult): Promise<void>` | Inserts run summary row |
| `logEvalResult` | `(eval: EvalResult): Promise<void>` | Inserts benchmark eval row |
| `getAnalyticsKPIs` | `(): Promise<AnalyticsKPIs>` | Returns aggregated KPIs |

**Tables auto-created:**
- `copilot_runs` (MergeTree, ordered by `created_at, run_id`)
- `eval_results` (MergeTree, ordered by `created_at, eval_id`)

**Local JSON fallback:** `.clickhouse_fallback/runs.jsonl` and `evals.jsonl` (created next to `cwd()`)

**`AnalyticsKPIs` shape:**
```ts
{
  totalRuns, avgFilledCount, avgMissingCount, avgConflictCount,
  avgDurationMs, avgAccuracy, avgCompleteness,
  topFlagCategories: Array<{category, count}>,
  recentRuns: Array<{runId, filledCount, missingCount, conflictCount, durationMs, createdAt}>,
  source: "clickhouse" | "local_fallback"
}
```

#### `GET /api/integrations/analytics`

Returns `AnalyticsKPIs` for the Tab 2 dashboard.

#### `POST /api/integrations/analytics`

Accepts a `CopilotRunResult` (zod-validated shape), calls `logRunResult`.

**Env vars:** `CLICKHOUSE_URL`, `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD`, `CLICKHOUSE_DATABASE`

---

### Security Checklist (Aikido compliance)
- [x] All route inputs validated with `zod` schemas
- [x] No `eval`, `Function()`, or `dangerouslySetInnerHTML` anywhere
- [x] No hardcoded secrets — all keys from `process.env.*`
- [x] Phone numbers accepted dynamically from request body only
- [x] `DEMO_FALLBACK` mode for all 4 integrations
- [x] Private key resolved from file path or normalised inline PEM
- [x] ClickHouse fallback to local JSONL on network failure

### Known Gaps / TODOs for Next Sprint
- Gradium WebSocket streaming (real-time audio chunks) not yet wired to WS route — current impl uses REST for transcript processing; WS session token is returned to client for direct connection.
- Web Speech API STT is best-effort (Chrome/Edge only); Gradium's own STT will be used over WebSocket once the widget upgrades to native WS streaming.
- ClickHouse `flag_categories` stored as comma-separated string for simplicity; could use Array type in a future migration.
