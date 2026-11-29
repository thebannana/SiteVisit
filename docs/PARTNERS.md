# Technology partners: how each side challenge was addressed

Reonic Site Visit Copilot uses six partner technologies. Each one does a real job in the product, not just a demo call. This document explains, per partner, **what we built, where it runs in the code, how to see it in the app, and how it behaves without the partner key**.

| Partner | Role in the product | Where to see it |
| --- | --- | --- |
| [Google Gemini](#google-gemini-google-deepmind) | The AI brain: photo understanding, conversation analysis, checklist filling, red flags, speech-to-text | New site visit → Generate; Transcriptions |
| [Aikido Security](#aikido-security) | Repository scanning; every finding fixed | Response headers, CSP, error handling |
| [Vonage](#vonage) | Two-factor sign-in, SMS-verified signatures, reopening, password delivery | Login; Sign; Reopen; Admin → Users |
| [Gradium](#gradium) | Spoken report summary in English and German | Report page → voice summary |
| [Tavily](#tavily) | Grounding every red flag in real German/EU regulation | Report page → Planner red flags |
| [ClickHouse](#clickhouse) | Pipeline telemetry and analytics | Admin → Analytics |

Technical background for everything below: [ARCHITECTURE.md](ARCHITECTURE.md). Endpoint details: [API.md](API.md).

---

## Google Gemini (Google DeepMind)

**What we built:** a **multi-stage, multimodal agentic pipeline** on Gemini that turns raw site-visit material into a filled, evidence-backed Reonic checklist, plus **in-app speech-to-text with speaker separation**.

**Model and SDK:** `gemini-3.8-flash` through the official `@google/genai` SDK.

### Four specialised stages, not one prompt

| Stage | Gemini capability used | Output |
| --- | --- | --- |
| **1 · Vision Triage** | Multimodal image understanding, 6 photos in parallel | Category (16 classes), description, tile type, OCR of meter serials/readings and boiler nameplates, hazards, photo-quality flags (glare, blur, too dark, finger in frame) |
| **2 · Transcript Extractor** | Long-context reasoning over an hour-long conversation | Speaker roles (Consultant / Homeowner / reference video), checklist-relevant claims with verbatim quotes and timestamps |
| **3 · Cross-Check & Schema Mapper** | Reasoning across both modalities, one parallel call per checklist block, plus a separate red-flag call | Every checklist item decided: answer, photo slots, evidence, `conflict` when photo and speech disagree, `missing` when nothing supports an answer |
| **4 · Regulations + Telemetry** | (Tavily and ClickHouse; see below) | Grounded red flags, logged run |

### What makes it robust

- **Structured output everywhere:** every call uses `responseMimeType: "application/json"` with a `responseSchema`, so results are typed data, not prose.
- **Thinking levels tuned per stage** and A/B tested: `LOW` for vision and transcript, the model default for the judge (99.0 % accuracy). `LOW` for the judge is ~3.5× faster at 95.4 %.
- **Retries** with exponential backoff on rate limits, transient errors, malformed or truncated JSON, plus validation that rejects incomplete answers (for example, too few checklist items covered).
- **Hallucination guards in TypeScript:** short IDs (`ITEM_12_P3`) instead of UUIDs in prompts, every returned ID validated, evidence-free answers demoted to `missing`, quotes re-anchored to the real transcript, signature fields never filled.
- **Multilingual:** German and English conversations; the checklist answers come out in the checklist's language.

### Speech-to-text (Transcriptions tab)

The browser records the conversation and sends 16 kHz WAV. Gemini returns a **speaker-separated transcript** ("Speaker 1/2…", start time, verbatim text) plus a title, summary and language, in exactly the format of Reonic's sample transcripts. Recordings over 14 MB go through the **Gemini Files API**. Tested: 40 s → 6 correct segments in 11.7 s; 5 min → 54 segments in 28.5 s.

### Measured quality

Synthetic benchmark with ground truth (3 visits, junk files, glare/dark photos, a reference-video speaker, an injected conflict): **precision 100 %, recall 98.3 %, hallucination 0 %, speaker roles 100 %, conflict detected 1/1, overall 99.5 %**.

**Code:** `src/lib/pipeline/` (`geminiClient.ts`, `visionTriage.ts`, `transcriptAnalyzer.ts`, `crossCheckMapper.ts`), `src/lib/server/transcriptions.ts`, `src/eval/`.

---

## Aikido Security

**What we did:** we **connected the GitHub repository to Aikido, ran the scan, and fixed every finding Aikido reported**. We also built the app security-first from the start.

### Fixes made in response to the Aikido scan

These are in commit `27aad84` ("Upgrade to Next.js 16 and add security headers"):

| Finding area | Fix |
| --- | --- |
| Outdated framework | Upgraded Next.js 15.5 → **16.4.6** and React to 19.3. |
| Missing Content Security Policy | **Nonce-based CSP on every page** (`src/proxy.ts`): a fresh nonce per request, `script-src 'self' 'nonce-…' 'strict-dynamic'`, no `unsafe-eval` in production, `object-src 'none'`, `frame-ancestors 'none'`, `base-uri 'self'`, `form-action 'self'`. API responses get `default-src 'none'`. The theme script in the root layout carries the nonce. |
| Missing security headers | **HSTS** (production), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` (microphone only, for the recorder), `Cross-Origin-Opener-Policy: same-origin` (`next.config.ts`). |
| Information disclosure | `X-Powered-By` removed. Server errors no longer echo internal messages (stack traces, upstream API errors) to the client; details stay in the server log. |

### Security built in by design

- **Authentication:** scrypt password hashing with per-password salt and timing-safe comparison, password + SMS code on every sign-in, lockout after 5 failed attempts, temporary passwords that expire after 24 h and must be replaced.
- **Sessions:** a random 32-byte token in an `httpOnly`, `SameSite=Lax` cookie (`Secure` in production); only its SHA-256 hash is stored.
- **Authorisation:** every API route requires a session (including the integration and pipeline routes); admin routes require the admin role; users only see their own data, and inaccessible resources return 404.
- **Input validation:** zod schemas on every request body and query, plus file-type and size limits on uploads.
- **File access:** uploads live outside the public folder and are served only after an ownership check, with path-traversal protection.
- **Secrets:** environment variables only; `.env*`, `*.key` and `*.pem` are git-ignored; nothing is hard-coded.
- **Attack surface reduction:** we removed the homeowner-SMS endpoint once it was no longer needed, so no route can text arbitrary numbers.
- **AI output treated as untrusted:** every ID, slot and value from Gemini is validated before it's stored, and no AI or user content is rendered as raw HTML.

Full table: [ARCHITECTURE.md → Security](ARCHITECTURE.md#security).

---

## Vonage

**What we built:** Vonage is the **trust layer**. Every sign-in, every signature on a report, and every reopening of a closed report is confirmed with a one-time SMS code through **Vonage Verify v2**. New users get their temporary password through the **Vonage SMS API**.

| Flow | API | What happens |
| --- | --- | --- |
| **Two-factor sign-in** | Verify v2 | After the password, a code goes to the phone on the user's account; 5 wrong codes → start over. |
| **Consultant signature** | Verify v2 | "Sign" sends a code to the consultant's own phone; on success the signature is recorded with name, time and masked phone, and a section marked `locksSegment` becomes read-only. |
| **Customer signature** | Verify v2 | The consultant enters the customer's mobile number and full name on site; the customer reads back the code. The report closes automatically when every visible signature is done. |
| **Reopening a closed report** | Verify v2 | Requires a written reason and a code to the reopening user's phone; the event and the removed signatures are kept in the report's audit trail. |
| **Inviting users** | SMS API | An admin creates an account; Vonage texts a 24-hour temporary password. |

**Design details**

- JWT authentication for Verify v2 (application ID + private key, from a file or the environment); key/secret for the SMS API.
- **No hard-coded phone numbers:** recipients come from user accounts or are typed in per signature.
- Codes expire after 10 minutes with 5 attempts; pending verifications are cancelled when a new one is requested.
- Phone numbers are shown masked everywhere (`+49 ••• ••• 4567`).
- **Demo mode** (`DEMO_FALLBACK=true`): no SMS is sent and the code is `123456`, labelled in the UI. Outside demo mode a missing Vonage configuration is a clear error, never a silent bypass, because these calls protect sign-in and signatures.

**Code:** `src/lib/server/vonage.ts`, `src/app/api/auth/*`, `src/app/api/reports/[id]/sign/*`, `src/app/api/reports/[id]/reopen/*`, `src/lib/server/users.ts`.

---

## Gradium

**What we built:** a **spoken summary of every report**, generated with **Gradium text-to-speech**, so a consultant can listen to where a report stands, for example in the car between visits.

- **Content:** "31 of 55 fields are complete. One conflict: roof tile type. 23 fields are missing, including … Top risk, high: meter cabinet replacement required. 0 of 7 signatures are done." It is built only from the stored report (never from client text), written for speech (no symbols, at most three item names per list), and follows the conditional logic, so hidden fields aren't mentioned.
- **Bilingual:** English or German, following the app's language, with Gradium's flagship voices (overridable with `GRADIUM_VOICE_EN` / `GRADIUM_VOICE_DE`).
- **Captioned:** the spoken text is returned alongside the WAV audio, so the UI shows it as a caption (accessibility).
- **Efficient:** the audio is cached per report version and language, so replays don't spend Gradium credits; text stays under the per-request character limit.
- **Graceful:** without a key or in demo mode, the player says the voice summary is unavailable.

**Code:** `src/lib/server/gradium.ts` (REST `POST /api/speech/tts`), `src/lib/server/spokenSummary.ts`, `src/app/api/reports/[id]/summary-audio/route.ts`, `src/components/SummaryPlayer.tsx`.

---

## Tavily

**What we built:** **regulatory grounding for every planner red flag.** When the pipeline spots a risk, Tavily searches for the authoritative rule and attaches a summary and a clickable source to the flag.

| Red-flag category | Regulation searched |
| --- | --- |
| Meter cabinet | VDE-AR-N 4100 (technical connection rules, meter cabinets) |
| Asbestos | TRGS 519 (asbestos demolition, renovation, maintenance) |
| Grid rules | § 14a EnWG (controllable consumption devices) |
| Heat pump siting | R290 propane heat pumps, EN 378 safety clearances |
| Dimensions | PV roof-area and installation requirements (DIN VDE) |

- Runs as Stage 4 of the pipeline, after Gemini has produced the flags, so search is targeted rather than speculative.
- Only the `regulationCheck` field is taken from the search; Tavily can never change the AI's findings themselves.
- The UI shows the summary and source link under each flag ("Regulation check · Tavily"); the PDF report includes the sources.
- **Fallback:** without a key or network, built-in summaries with links to the same official sources are used, so every flag always cites a source.

**Code:** `src/lib/integrations/tavily.ts`, `src/lib/pipeline/stage4Hooks.ts`, `src/components/RightPanel.tsx` (`RedFlagsBanner`).

---

## ClickHouse

**What we built:** **pipeline telemetry and the admin analytics dashboard** on ClickHouse Cloud.

- Every report generation writes a row to `copilot_runs`: run ID, filled/missing/conflict counts, duration, number and categories of red flags.
- The admin **Analytics** page aggregates it in ClickHouse SQL: total runs, average duration, average filled/conflict/missing fields, the **most common red-flag categories** (`arrayJoin(splitByChar(...))`), and the latest runs. This sits alongside report statistics from the app database.
- **Data hygiene:** analytics only count runs of reports that still exist (a parameterised `arrayExists(p -> startsWith(run_id, p), {prefixes:Array(String)})` filter), and deleting a draft also deletes its runs (`ALTER TABLE … DELETE`).
- **Zero setup:** the database and tables are created automatically on first use; all queries use bound parameters.
- **Fallback:** if `CLICKHOUSE_URL` is missing or the service is unreachable, the same rows go to a local JSONL mirror and the dashboard reads from there, labelled "Local file (ClickHouse not connected)" instead of "Live · ClickHouse".

**Code:** `src/lib/integrations/clickhouse.ts`, `src/lib/server/generate.ts`, `src/app/api/admin/stats/route.ts`, `src/components/AdminAnalytics.tsx`.

---

## How to verify quickly

1. Set the partner keys in `.env.local` and `DEMO_FALLBACK=false` (see the [README](../README.md#configuration)).
2. **Vonage:** sign in; the SMS code arrives on the admin phone.
3. **Gemini:** *Transcriptions* → record a short conversation; then *New site visit* → pick it, add photos from `public/demo-data/images/`, generate.
4. **Tavily:** on the report, open a red flag and check its "Regulation check · Tavily" source link.
5. **Vonage again:** sign a field; then reopen the closed report with a reason.
6. **Gradium:** play the voice summary on the report page.
7. **ClickHouse:** *Admin → Analytics* shows "Live · ClickHouse" with the new run.
8. **Aikido:** open DevTools → Network on any page and check the `Content-Security-Policy` (with nonce), `Strict-Transport-Security` (production), `X-Frame-Options` and `Permissions-Policy` headers.
