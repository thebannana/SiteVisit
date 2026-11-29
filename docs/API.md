# API reference

All endpoints are Next.js route handlers under `src/app/api/`. They run on the Node.js runtime and exchange JSON unless noted.

**Conventions**

- **Auth.** Unless marked *public*, every endpoint requires a signed-in session (the `sv_session` httpOnly cookie set by the login flow). Missing or expired session → `401 { "error": "Not signed in." }`. *Admin* endpoints additionally return `403` for non-admins.
- **Errors** are always `{ "error": "<human-readable message>" }` with a 4xx/5xx status. Upstream details (Gemini, Vonage, …) are logged on the server only, never returned.
- **Validation.** Request bodies and query strings are validated with zod; invalid input → `400` with the first validation message.
- **Ownership.** Users can only access their own reports and transcriptions; admins can access all reports. A report you can't access returns `404`, not `403`, so IDs can't be probed.
- **Demo mode.** With `DEMO_FALLBACK=true`, endpoints that send SMS codes return `"demo": true`, send nothing, and accept the code `123456`.
- **Headers.** API responses carry `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'` plus the global security headers (see [ARCHITECTURE.md](ARCHITECTURE.md#security)).

Shared types referenced below live in [src/lib/reportTypes.ts](../src/lib/reportTypes.ts), [src/types/copilot.ts](../src/types/copilot.ts) and [src/types/checklist.types.ts](../src/types/checklist.types.ts).

## Overview

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| POST | `/api/auth/login` | public | Step 1: username/email + password, sends SMS code |
| POST | `/api/auth/verify` | pending session | Step 2: SMS code |
| POST | `/api/auth/set-password` | pending session | First sign-in: replace the temporary password |
| POST | `/api/auth/logout` | any | End the session |
| GET | `/api/reports` | user | List reports |
| POST | `/api/reports` | user | Create a draft report (multipart) |
| GET | `/api/reports/:id` | user | Report detail |
| PATCH | `/api/reports/:id` | user | Save edits to checklist items |
| DELETE | `/api/reports/:id` | user | Delete a draft (and its telemetry) |
| POST | `/api/reports/:id/generate` | user | Run the AI pipeline |
| POST | `/api/reports/:id/photos` | user | Upload extra photos to a draft |
| GET | `/api/reports/:id/photos/:name` | user | Serve a report photo |
| POST | `/api/reports/:id/sign/start` | user | Send a signature code |
| POST | `/api/reports/:id/sign/verify` | user | Confirm a signature code |
| POST | `/api/reports/:id/reopen/start` | user | Reopen a closed report: send code |
| POST | `/api/reports/:id/reopen/verify` | user | Reopen a closed report: confirm code |
| GET | `/api/reports/:id/summary-audio` | user | Spoken report summary (WAV) |
| GET | `/api/transcriptions` | user | List your transcriptions |
| POST | `/api/transcriptions` | user | Transcribe a recording (multipart) |
| GET | `/api/transcriptions/:id` | user | Transcription detail |
| DELETE | `/api/transcriptions/:id` | user | Delete a transcription |
| GET | `/api/checklists` | user | List checklist templates |
| POST | `/api/checklists` | user | Save an imported checklist |
| GET | `/api/admin/users` | admin | List users |
| POST | `/api/admin/users` | admin | Create a user (temporary password by SMS) |
| POST | `/api/admin/users/:id/reset` | admin | Send a new temporary password |
| GET | `/api/admin/stats` | admin | Analytics dashboard data |
| POST | `/api/pipeline/run` | user | Run the pipeline directly (stateless) |
| GET | `/api/pipeline/eval` | admin | Run the synthetic evaluation suite |
| GET / POST | `/api/integrations/analytics` | admin / user | Telemetry KPIs / log a run |
| POST | `/api/integrations/2fa/start` | user | Low-level Vonage Verify start |
| POST | `/api/integrations/2fa/verify` | user | Low-level Vonage Verify check |
| GET / POST | `/api/integrations/voice` | user | Legacy voice-widget endpoints |

---

## Authentication

Sign-in is two-step (password, then SMS code), with a third step on first sign-in. The session cookie moves through the stages `otp` → (`set_password`) → `active`; only `active` sessions can use the rest of the API.

### POST `/api/auth/login` (public)

```json
{ "username": "ada or ada@example.com", "password": "…" }
```

**200**: password correct; an SMS code was sent to the account's phone and a pending session cookie is set (valid 10 minutes).

```json
{ "next": "otp", "phoneHint": "+49 ••• ••• 4567", "demo": false }
```

| Status | When |
| --- | --- |
| 401 | Wrong username or password (same generic message for both; unknown usernames take the same time). Also an expired temporary password. |
| 429 | Locked after 5 failed attempts, for 15 minutes. |
| 503 | The SMS code could not be sent (Vonage not configured or unreachable). |

### POST `/api/auth/verify` (pending session)

```json
{ "code": "123456" }
```

**200**: `{ "next": "done" }` (session is now active, 12 hours) or `{ "next": "set_password" }` on first sign-in.
**400** wrong code (with attempts left); **401** sign-in expired or too many wrong codes (5); **503** Vonage unreachable.

### POST `/api/auth/set-password` (session in `set_password` stage)

```json
{ "password": "new password", "confirm": "new password" }
```

**200**: `{ "next": "done" }`. **400** if the passwords differ, are too weak (minimum 10 characters, letters and numbers) or equal the temporary one.

### POST `/api/auth/logout`

**200**: `{ "ok": true }`; the session is deleted and the cookie cleared.

---

## Reports

A report is created as a **draft** from the inputs, filled by the pipeline, edited, signed, then **closed** (read-only). A closed report can be reopened.

### GET `/api/reports`

**200**: `{ "reports": ReportSummary[] }`, newest first. Admins get every user's reports.

`ReportSummary`: `id`, `title`, `status` (`draft` | `closed`), `ownerName`, `createdAt`, `updatedAt`, `closedAt`, `hasResult`, `runError`, `counts` `{ filled, verified, conflict, missing, total }`, `signaturesDone`, `signaturesRequired`.

### POST `/api/reports` (multipart/form-data)

| Field | Type | Notes |
| --- | --- | --- |
| `title` | string | Required, max 200 characters. |
| `checklistId` | string | `default` or the ID of a saved checklist. |
| `transcript` | JSON string | Optional. `{ meetingName?, segments: [{ timeSeconds, speaker, text }] }`. |
| `voiceNotes` | JSON string | Optional. `[{ timestamp, quote }]`. |
| `photos` | file[] | Optional. JPG, PNG, WEBP or HEIC; max 15 MB each, 80 per report. macOS junk (`__MACOSX/`, `._*`) is skipped. |

At least one of transcript, voice notes or photos is required. Generation is a separate call.

**201**: `{ "id": "<report id>" }`. **400** for invalid fields or files.

### GET `/api/reports/:id`

**200**: `{ "report": ReportDetail, "generating": boolean }`.

`ReportDetail` = `ReportSummary` plus `ownerId`, `checklist` (the Reonic checklist), `transcript`, `voiceNotes`, `photos` `[{ fileName, url, size }]`, `result` (`CopilotRunResult` or `null`), `items` (current answers by item ID), `signatures` (by item ID: `signedAt`, `signerName`, `phoneHint`, `segmentKey`).

### PATCH `/api/reports/:id`

Saves the user's edits. Edited items become `verified` (confidence 1); emptied items become `missing`.

```json
{
  "changes": {
    "<itemId>": { "value": "<partId>" },
    "<itemId>": { "value": ["<partId>", "<partId>"] },
    "<itemId>": { "value": "free text" },
    "<itemId>": { "value": null },
    "<itemId>": { "imageParts": { "<partId>": ["/api/reports/<id>/photos/<name>"] } }
  }
}
```

**200**: `{ "items": { … } }` (the full, updated answer map). **409** if the report is closed or the item is in a signed (locked) section.

### DELETE `/api/reports/:id`

Deletes a **draft** and its photos, and removes its pipeline runs from telemetry (ClickHouse and the local fallback file), so analytics only reflect existing reports.

**200**: `{ "ok": true }`. **409** for closed reports or while generation is running.

### POST `/api/reports/:id/generate`

Runs the 4-stage pipeline on the report's stored inputs and saves the result. Synchronous: takes roughly 1–3 minutes depending on photo count and Gemini thinking settings.

**200**: `{ "ok": true }`. **502** if the pipeline failed; the report keeps its inputs and `runError` is set so the UI can offer a retry. Not allowed on closed or partly signed reports.

### POST `/api/reports/:id/photos` (multipart)

`photos`: one or more image files (same limits as above). Draft reports only.

**201**: `{ "photos": [{ "fileName", "url", "size" }] }`. Attach them to an image slot afterwards with `PATCH` (`imageParts`).

### GET `/api/reports/:id/photos/:name`

Returns the image bytes with the right content type. Photos are stored outside `public/` and only served to the report's owner or an admin; path traversal is rejected (`404`).

### POST `/api/reports/:id/sign/start`

```json
{ "itemIds": ["<signature item id>"], "phone": "+49 151 2345678", "signerName": "Max Mustermann" }
```

- Your own signatures (`signingPersonType: "User"`): the code goes to the phone on your account; omit `phone` and `signerName`.
- Customer or other-person signatures: `phone` (international format) and `signerName` are required.
- `itemIds: []` closes a report whose checklist has no Signature items.

**200**: `{ "signRequestId", "phoneHint", "demo" }`. The code is valid for 10 minutes. **409** if the report is closed or not generated yet.

### POST `/api/reports/:id/sign/verify`

```json
{ "signRequestId": "…", "code": "123456" }
```

**200**: `{ "report": ReportDetail }` with the signatures recorded (and `status: "closed"` once every visible signature is done). Segments with `locksSegment` become read-only. **400** wrong code (5 attempts); **410** expired; **429** too many attempts.

### POST `/api/reports/:id/reopen/start`

Reopening a closed report (owner or admin) needs a reason and an SMS code to the reopening user's phone.

```json
{ "reason": "Customer sent the missing meter photo" }
```

**200**: `{ "reopenRequestId", "phoneHint", "demo" }`. **409** if the report isn't closed.

### POST `/api/reports/:id/reopen/verify`

```json
{ "reopenRequestId": "…", "code": "123456" }
```

**200**: `{ "report": ReportDetail }`, back in `draft`. Signatures are removed; the reopen event, its reason and the previous signatures stay in the report's history.

### GET `/api/reports/:id/summary-audio?lang=en|de`

Reads a short summary of the report aloud with Gradium: fields complete, conflicts, missing fields, top risk, signature status. Built only from the stored report.

**200**: `audio/wav`; the spoken text is in the `X-Summary-Text` response header (URI-encoded). Responses are cached per report version and language. **503** when Gradium is not configured or demo mode is on; **502** on a Gradium error.

---

## Transcriptions

In-app recordings transcribed by Gemini into the same transcript format as an imported file. Private to their owner. The audio itself is not stored.

### GET `/api/transcriptions`

**200**: `{ "transcriptions": TranscriptionSummary[] }`, newest first.

`TranscriptionSummary`: `id`, `title`, `summary`, `language` (ISO 639-1), `durationMs`, `createdAt`, `segmentCount`, `speakerCount`.

### POST `/api/transcriptions` (multipart)

| Field | Type | Notes |
| --- | --- | --- |
| `audio` | file | WAV (the web app sends 16 kHz mono WAV), or webm, ogg, mp3, mp4/aac, flac. Max 64 MB (about 30 minutes of 16 kHz WAV). |
| `durationMs` | number | Recording length, used for display. |
| `title` | string | Optional; if empty, Gemini suggests one. |

Audio up to 14 MB is sent inline to Gemini; larger files go through the Gemini Files API and are deleted afterwards.

**201**: `{ "id": "…" }`. **400** for a missing, empty, too large or unsupported file; **502** if transcription failed. Typical time: ~12 s for a 40 s recording, ~30 s for 5 minutes.

### GET `/api/transcriptions/:id`

**200**: `{ "transcription": TranscriptionDetail }` = summary fields plus `transcript: { meetingName, segments: [{ timeSeconds, speaker: "Speaker 1", text }] }`.

### DELETE `/api/transcriptions/:id`

**200**: `{ "ok": true }`. Reports that already used the transcription keep their own copy.

---

## Checklists

### GET `/api/checklists`

**200**: `{ "checklists": [{ "id", "name", "builtIn", "createdAt", "blocks" }] }`. `default` is Reonic's standard checklist ([public/demo-data/checklist.example.en.json](../public/demo-data/checklist.example.en.json)).

### POST `/api/checklists`

```json
{ "name": "Heat pump survey v2", "checklist": { "type": "…", "blocks": [ … ] } }
```

The checklist is validated structurally against Reonic's schema (blocks → segments → items; Checkbox/Radio/Image items need `parts`). Saved checklists are available to the whole team.

**201**: `{ "id": "…" }`. **400**: `Not a valid Reonic checklist (<path>: <problem>).`

---

## Admin

### GET `/api/admin/users`

**200**: `{ "users": [{ "id", "username", "email", "firstName", "lastName", "phoneHint", "role", "pendingFirstLogin", "createdAt" }] }`. Phone numbers are masked.

### POST `/api/admin/users`

```json
{ "firstName": "Max", "lastName": "Muster", "username": "max", "email": "max@example.com", "phone": "+49 151 2345678", "role": "user" }
```

Creates the user with a random 10-character temporary password (valid 24 hours), texted to their phone.

**201**: `{ "id", "smsSent": true }`. If the SMS failed: `smsSent: false` plus `smsError`. In demo mode (no SMS) the response includes `demoTempPassword` so the admin can pass it on. **409** if the username or email is taken.

### POST `/api/admin/users/:id/reset`

Sends a new temporary password and signs the user out everywhere. **200**: same delivery object as above.

### GET `/api/admin/stats`

**200**:

```json
{
  "reports": { "total", "drafts", "closed", "failedGenerations", "avgHoursToClose", "avgItems": { "filled", "verified", "conflict", "missing", "total" } },
  "users": { "total", "pendingFirstLogin" },
  "perUser": [{ "name", "drafts", "closed" }],
  "telemetry": AnalyticsKPIs | null
}
```

`telemetry` only counts pipeline runs of reports that still exist (see [ARCHITECTURE.md](ARCHITECTURE.md#telemetry-and-analytics)).

---

## Pipeline

### POST `/api/pipeline/run`

Stateless pipeline run (no report is stored). JSON or multipart.

JSON body:

```json
{
  "checklistTemplate": { … },
  "photos": [{ "fileName": "IMG_1.jpg", "base64": "…", "mimeType": "image/jpeg" }],
  "transcript": { "segments": [ … ] },
  "voiceNotes": [{ "timestamp": "…", "quote": "…" }],
  "visitId": "visit-1",
  "runId": "optional"
}
```

Multipart: `checklist`, `transcript` and `voiceNotes` as JSON strings, `photos` as files. Without `checklistTemplate`, Reonic's example checklist is used. With `visitId` of an eval fixture and no photos, that visit's demo photos are used.

**200**: `CopilotRunResult` plus `meta { photosReceived, photosAnalyzed, photosIgnoredAsJunk, speakerRoles, claimsExtracted, timings }`. Limits: 80 photos, 15 MB each.

### GET `/api/pipeline/eval` (admin)

```
?visit=all|visit-1|visit-2|visit-3&stage1=catalog|live&mode=full|deterministic&includeResults=0|1
```

Runs the synthetic evaluation suite and returns deterministic check results, per-visit scores, a summary and chart-ready analytics. Returns `404` in production unless `ENABLE_EVAL_ROUTE=true`. See [ARCHITECTURE.md](ARCHITECTURE.md#evaluation).

---

## Integrations (low-level)

These endpoints wrap partner APIs directly. The app's own flows (login, signing, reopening) use the server-side helpers in [src/lib/server/vonage.ts](../src/lib/server/vonage.ts) instead; these remain for direct testing.

| Endpoint | Body → Response |
| --- | --- |
| `POST /api/integrations/2fa/start` | `{ "phone": "+49…" }` → `{ "requestId" }` (Vonage Verify v2) |
| `POST /api/integrations/2fa/verify` | `{ "requestId", "code" }` → `{ "granted": boolean, "signedAt": string \| null }` |
| `GET /api/integrations/analytics` (admin) | → `AnalyticsKPIs` for existing reports only |
| `POST /api/integrations/analytics` | `CopilotRunResult` → `{ "logged": true }` |
| `GET /api/integrations/voice` | → Gradium realtime session config (legacy voice widget) |
| `POST /api/integrations/voice` | `{ "transcript", "intent": "note" \| "question", "missingItems"? }` → `{ "intent", "spokenReply", "voiceNotes" }` (legacy voice widget, superseded by `/api/transcriptions`) |

`AnalyticsKPIs`: `totalRuns`, `avgFilledCount`, `avgMissingCount`, `avgConflictCount`, `avgDurationMs`, `avgAccuracy`, `avgCompleteness`, `topFlagCategories [{ category, count }]`, `recentRuns [{ runId, filledCount, missingCount, conflictCount, durationMs, createdAt }]`, `source` (`clickhouse` | `local_fallback`).

---

## The pipeline result (`CopilotRunResult`)

Defined in [src/types/copilot.ts](../src/types/copilot.ts). The main fields:

| Field | Meaning |
| --- | --- |
| `runId` | `run_<first 8 chars of report id>_<time>` for report generations. |
| `checklistTemplate` | The checklist the run filled. |
| `items` | `Record<itemId, FilledItemResult>`: `status` (`filled` \| `verified` \| `conflict` \| `missing`), `confidence` (0–1), `value` (part ID for Radio, part IDs for Checkbox, text for Freetext), `imageParts` (`partId → photo URLs`), `evidence[]`, `conflictNote?`, `missingPrompt?` (a suggested question for the missing field; kept in the data, not shown in the UI). |
| `evidence` | `{ type: "photo", fileUrl, fileName, caption, qualityIssues? }`, `{ type: "transcript", segmentIndex, timeSeconds, speaker, speakerRole, quote }` or `{ type: "voice_note", timestamp, quote }`. |
| `flags` | `PlannerFlag[]`: `level` (`high` \| `medium` \| `low`), `category` (`meter_cabinet`, `asbestos`, `dimensions`, `heating`, `grid_rules`), `title`, `description`, `evidence`, `regulationCheck { summary, sourceTitle, sourceUrl }`. |
| `unassignedPhotos` | Photos that matched no slot, for the user to drag in manually. |
| `stats` | `filledCount`, `missingCount`, `conflictCount`, `durationMs`. |
