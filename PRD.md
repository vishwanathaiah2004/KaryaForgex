# KaryaAI: PRD + Build Spec (ForgeX 2026, 6-hour build)

> Put this file in the repo root. Claude Code: follow this spec exactly. Do not add features that aren't listed here.

## 1. Product in one line
Supervisors speak shift updates in a voice web call. A Hey Koala voice agent logs them through our tools. Our AWS Bedrock reasoning layer forecasts which orders will be late and briefs the owner by voice before it happens.

## 2. Users and jobs
| User | Job | Screen |
|---|---|---|
| Supervisor | Report progress or a breakdown in under 60 seconds, by voice, in English, Kannada or a mix | `/supervisor` (mobile) |
| Owner | Know which orders will be late and approve a fix by voice | `/dashboard` (laptop) and `/owner` (mobile voice) |
| Judge | See voice, then data, then forecast, then alert, live | the projected dashboard |

## 3. Demo flow (the definition of done)
1. A judge opens `/supervisor` on a phone, taps **Start check-in**, and says: "Order 482, 300 done, machine 2 is down."
2. The agent confirms: "300 on 482, and machine 2 down. Correct?" The judge says yes, and the agent calls `log_progress` and `report_issue`.
3. The dashboard updates in under 2 seconds. Order 482 turns AMBER or RED, with a forecast ship date and a label.
4. The backend runs the risk engine, then Bedrock writes the alert (cause and recommended fix). It shows as a banner, and `/owner` shows "KaryaAI is calling".
5. A second judge taps it on `/owner`. The agent reads the Bedrock brief, the owner says "approve overtime", and the agent calls `approve_action`. The dashboard shows the decision.
6. The call ends. Bedrock writes a shift summary from the transcript, shown on the dashboard.

## 4. Scope
**MUST:** steps 1 to 6 above, a seeded demo factory, English and Kannada-English mix, secure tool calls, risk-engine unit tests.
**NICE (only after step 6 works twice):** Hindi, buyer status page, daily summary view.
**OUT:** auth system, multiple factories, phone numbers or telephony (the Hey Koala API we have is web-call only), payments, ERP.

## 5. Architecture
```
[Next.js web]  /supervisor  /owner  /dashboard
     │  POST /api/calls/start (role)          ▲ SSE /api/stream
     ▼                                         │
[Express API] ──POST https://worker.heykoala.ai/webCall (X-API-Key, server only)
     ▲  ▲
     │  └── Hey Koala agent → POST /hk/webhook?k=WEBHOOK_SECRET → returns prompt, STT/LLM/TTS, tools
     └───── Hey Koala agent → tool calls → /tools/* (header x-call-token, signed per call)
                     │
              risk engine (plain code) → if status worsens → Bedrock (Converse API) → alert
              call end → Bedrock → shift summary
              SQLite (better-sqlite3)
```
**Division of labour (say this to judges):** Hey Koala runs the live conversation: speech-to-text, a fast small model for dialogue, text-to-speech, barge-in. **AWS Bedrock is the reasoning engine.** It diagnoses risk, recommends fixes, writes owner briefings, and structures each shift from the transcript. Ship-date arithmetic is deterministic code, never the LLM.

## 6. Repo layout
```
karyaai/
  PRD.md  CLAUDE.md  README.md  .env.example  .gitignore
  api/   (Express, TypeScript)
    src/index.ts            app, helmet, cors, rate-limit, routes
    src/env.ts              zod-validated env
    src/db.ts               better-sqlite3, schema, prepared statements
    src/seed.ts             demo factory
    src/risk.ts             computeRisk(): pure function
    src/bedrock.ts          explainRisk(), summarizeCall(), ownerBrief() with fallbacks
    src/heykoala.ts         startWebCall(), buildAgentConfig(role, ctx)
    src/security.ts         signCallToken(), verifyCallToken(), requireWebhookSecret
    src/events.ts           SSE hub
    src/routes/calls.ts     POST /api/calls/start, POST /api/calls/:id/transcript, POST /api/calls/:id/end
    src/routes/webhook.ts   POST /hk/webhook, POST /hk/events
    src/routes/tools.ts     /tools/*
    src/routes/dashboard.ts GET /api/state, GET /api/stream
    test/risk.test.ts  test/tools.test.ts
  web/   (Next.js App Router, TypeScript, Tailwind, shadcn/ui)
    app/supervisor/page.tsx  app/owner/page.tsx  app/dashboard/page.tsx
    lib/call.ts   (wraps @heykoalaai/client)
```

## 7. Data model (SQLite)
```
machines(id TEXT PK, name, status TEXT CHECK(status IN ('running','down')), down_reason)
people(id TEXT PK, name, role TEXT CHECK(role IN ('supervisor','owner')))
orders(id TEXT PK /* '482' */, buyer, part, qty_total INT, qty_done INT, qty_at_shift_start INT,
       machine_id, due_at TEXT ISO, status TEXT /* green|amber|red */, forecast_at, risk_reason)
progress_logs(id INTEGER PK, order_id, qty_done_total INT, delta INT, reported_by, at, source)
issues(id INTEGER PK, machine_id, order_id, description, severity TEXT CHECK(severity IN ('low','medium','high')), at, resolved INT)
alerts(id INTEGER PK, order_id, level, headline, cause, recommendation, spoken_brief, created_at, decision, decided_at)
calls(id TEXT PK, role, person_id, room_name, token_hash, started_at, ended_at, summary)
transcripts(id INTEGER PK, call_id, speaker, text, at)
```
**Seed:** 6 orders (482 is the one that slips), 5 machines, 2 supervisors, 1 owner. Use real-sounding parts: flange, bracket, shaft, bush. Shift starts at 08:00 today, 9 working hours. Include morning progress logs so the rates are realistic. Fix the seed time with `DEMO_NOW` if set.

## 8. Risk engine (`risk.ts`, pure, unit tested)
```
hoursElapsed = working hours since shift start (min 0.25)
actualRate   = (qty_done - qty_at_shift_start) / hoursElapsed     // pieces per hour
if machine.status === 'down' → effectiveRate = 0
remaining    = qty_total - qty_done
forecastAt   = remaining === 0 ? now : effectiveRate === 0 ? null : addWorkingHours(now, remaining / effectiveRate)
status:
  remaining === 0                        → green
  forecastAt === null                    → red   reason "machine down"
  forecastAt > due_at                    → red   reason "forecast after due date"
  forecastAt > due_at - 4 working hours  → amber reason "inside buffer"
  else                                   → green
```
Validation: `qty_done_total` must be between `qty_done` and `qty_total` (no going backwards, no overshoot). Anything else returns 422 with a speakable message.

## 9. Hey Koala integration (from the official guide)
**Start call (server only):** `POST https://worker.heykoala.ai/webCall`, header `X-API-Key`, body:
```json
{ "participant_name": "<person name>", "participant_identity": "<callId>",
  "webhook_url": "<PUBLIC_API_URL>/hk/webhook?k=<WEBHOOK_SECRET>",
  "metadata": { "callId": "<uuid>", "role": "supervisor|owner", "personId": "<id>" },
  "noise_cancellation": true, "noise_cancellation_provider": "krisp_viva", "noise_cancellation_level": 75 }
```
Return only `{ token, room_name, callId }` to the browser. The browser runs `new HeyKoalaCall().start({ token })`.

**Webhook response (`/hk/webhook`):** look up `metadata.callId`. Reject unknown or expired calls. Build:
```json
{
  "system_prompt": "<role prompt + live context: order list, machine list>",
  "model_type": "standard",
  "first_message": "<supervisor: 'Namaskara! Which order are you updating?'  owner: alert.spoken_brief>",
  "uninterruptible_greeting": false,
  "stt_config": { "provider": "sarvam", "config": { "model": "saaras:v3", "language": "unknown" } },
  "llm_config": { "provider": "inference", "config": { "model": "openai/gpt-5.4-mini", "temperature": 0.3 } },
  "tts_config": { "provider": "sarvam", "config": { "model": "bulbul:v3", "target_language_code": "en-IN", "speaker": "shubh" } },
  "tools": [ ...role tools, each with headers { "x-call-token": "<signed token for this callId>" } ],
  "vad_config": { "min_silence_duration": 0.55, "activation_threshold": 0.6, "min_speech_duration": 0.05,
    "prefix_padding_duration": 0.5, "min_endpointing_delay": 0.3, "max_endpointing_delay": 1.5,
    "min_interruption_duration": 0.5, "min_interruption_words": 0,
    "resume_false_interruption": true, "false_interruption_timeout": 0.9 },
  "call_event_webhook": { "webhook_url": "<PUBLIC_API_URL>/hk/events?k=<WEBHOOK_SECRET>",
    "call_events": ["room_started","room_finished","participant_joined","participant_left"] }
}
```
`activation_threshold` is 0.6 (up from 0.5) for a noisy venue. Try `target_language_code: "kn-IN"` for Kannada replies after English works.

**Supervisor tools**
| name | method / url | parameters |
|---|---|---|
| log_progress | POST /tools/log-progress | order_id string req; qty_done_total integer req ("total pieces finished so far for this order"); note string |
| report_issue | POST /tools/report-issue | machine_id string req (enum of seeded ids); description string req; severity enum low/medium/high req; order_id string |
| get_order_status | GET /tools/order-status/{order_id} | order_id string req, location path |

**Owner tools**
| name | method / url | parameters |
|---|---|---|
| get_at_risk_orders | GET /tools/at-risk | none. Returns cached Bedrock briefs, so it's fast |
| approve_action | POST /tools/approve-action | order_id string req; action enum overtime/move_machine/split_batch/notify_buyer req |

Every tool response is short JSON with a `say` field: one sentence the agent can speak.

**Supervisor system prompt (core):** "You are KaryaAI, a shift assistant on a factory floor. Callers are busy supervisors who may mix English, Kannada and Hindi. Keep every reply under 15 words. For each update, get the order number and the TOTAL pieces done so far, repeat the numbers back, and call log_progress only after the caller confirms. If they mention a stopped machine, call report_issue. Never invent order numbers; valid orders: {list}. Valid machines: {list}. If a tool returns an error, read its 'say' text. Reply in the caller's language."

## 10. Bedrock (`bedrock.ts`)
- SDK: `@aws-sdk/client-bedrock-runtime`, `ConverseCommand`. Model id from `BEDROCK_MODEL_ID` (use the model enabled on the ForgeX AWS account; check the console). Region from `AWS_REGION`.
- Structured output: pass `toolConfig` with ONE tool whose `inputSchema` is the JSON shape and `toolChoice: { tool: { name } }`. Read `toolUse.input`. Validate it with zod.
- `explainRisk(order, risk, issues, machines)` returns `{ headline, cause, recommendation: { action: 'overtime'|'move_machine'|'split_batch'|'notify_buyer', detail }, spoken_brief (≤ 45 words) }`
- `summarizeCall(transcriptLines, logsWritten)` returns `{ summary (≤ 60 words), missed_updates: string[], follow_ups: string[] }`
- Runs **asynchronously** when an order's status gets worse. The result is cached in `alerts` and pushed over SSE. Voice tools never wait on Bedrock.
- 10 s timeout and 1 retry. On failure, use a template fallback built from the risk output, so the demo never shows an empty alert.

## 11. Security checklist
- [ ] `HEYKOALA_API_KEY` and AWS credentials live only in `api/.env`. `.env` is in `.gitignore`. Commit `.env.example` only.
- [ ] `/hk/*` requires `?k=WEBHOOK_SECRET` (timing-safe compare), and `metadata.callId` must exist and be under 30 minutes old.
- [ ] `/tools/*` requires `x-call-token` = HMAC-SHA256(callId + expiry, TOOL_SIGNING_SECRET), checked and tied to the call's role (supervisor tools reject owner tokens and vice versa).
- [ ] zod validation on every body, param and env var. IDs must match seeded IDs (an allowlist), and quantities have bounds.
- [ ] SQL only through prepared statements.
- [ ] `helmet`, CORS allowlist (`WEB_ORIGIN`), `express-rate-limit` on `/api/calls/start` (10/min) and `/tools/*` (60/min), body limit 50 kB.
- [ ] The dashboard and the call-start endpoint require `DEMO_PIN` in a header (simple, fine for a demo; say so).
- [ ] Never log tokens, keys or full webhook bodies. Log callId and the event name.
- [ ] LLM output never runs as code or SQL. Bedrock output is validated by schema. Tools can't delete anything.

## 12. Testing
- **Unit (vitest):** `risk.test.ts`: green, amber, red-by-date, red-by-machine-down, complete, qty validation, working-hours maths.
- **API (vitest + supertest):** tools reject a missing or bad token (401), the wrong role (403) and bad bodies (422). The happy path writes the DB and emits SSE. The webhook rejects a bad `k` and an unknown callId.
- **Contract:** `scripts/fake-agent.http` (or curl) calls `/hk/webhook` and every tool like Hey Koala would. Test this without voice first.
- **Voice matrix (manual, record results in README):** English; Kannada-English mix; noise playing; interrupting the agent; wrong order number; quantity going backwards.
- **Demo rehearsal:** the full 6-step flow twice in a row without a restart. Record a backup video.

## 13. Env (`.env.example`)
```
PORT=4000
PUBLIC_API_URL=https://<tunnel-or-render-url>
WEB_ORIGIN=http://localhost:3000
HEYKOALA_API_KEY=
WEBHOOK_SECRET=
TOOL_SIGNING_SECRET=
DEMO_PIN=
AWS_REGION=
AWS_ACCESS_KEY_ID=
AWS_SECRET_ACCESS_KEY=
AWS_SESSION_TOKEN=
BEDROCK_MODEL_ID=
DEMO_NOW=
```
