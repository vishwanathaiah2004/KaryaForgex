# KaryaAI — engineering rules (read before changing code)

Spec: `PRD.md` is the source of truth. Do not add features that are not in it.
Designs: `stitch_karyaai_factory_voice_supervisor/` (Stitch HTML) are the visual source of truth.
Routes: `/dashboard`, `/orders/[id]`, `/supervisor`, `/owner`, `/` → `/dashboard`.

## Stack
- `api/`: Node + Express + TypeScript, better-sqlite3, zod, vitest + supertest, helmet, cors,
  express-rate-limit, OpenRouter chat completions (provider pinned to amazon-bedrock). Run with `tsx`.
- `web/`: Next.js App Router (v16, read `web/node_modules/next/dist/docs/` before using new APIs),
  Tailwind v4, shadcn-style components in `web/components/ui`, `@heykoalaai/client` wrapped by `web/lib/call.ts`.
- Root scripts: `npm run dev | test | typecheck | lint | check`.

## Secrets
- Keys live only in `api/.env` (gitignored). Never read, print, log or commit `.env`. Commit `.env.example` only.
- When a key is needed, ask the user to add it to `api/.env` by exact variable name. Never ask for a key in chat.
- Keys stay on the server. The browser only ever receives the Hey Koala call token.

## Security (PRD section 11) — keep all of these true
- `/hk/*` requires `?k=WEBHOOK_SECRET` (timing-safe compare); `metadata.callId` must exist and be < 30 min old.
- `/tools/*` requires `x-call-token` = HMAC-SHA256(callId.expiry) bound to the call's role.
- zod on every env var, body and param. IDs come from allowlists of seeded IDs; quantities are bounded.
- SQL only via prepared statements. helmet, CORS allowlist (`WEB_ORIGIN`), rate limits
  (`/api/calls/start` 10/min, `/tools/*` 60/min), JSON body limit 50 kB.
- `x-demo-pin` on dashboard APIs and call-start. Never log tokens, keys or full webhook bodies (log callId + event).
- LLM output never runs as code/SQL; LLM output is schema-validated; tools cannot delete anything.

## Behaviour rules
- Risk/forecast maths is deterministic code (`api/src/risk.ts`, `api/src/options.ts`), never the LLM.
- Voice tools respond in < 500 ms and always return `{ ok, say }`. LLM reasoning (AWS Bedrock (Claude Haiku 5.5) via the ForgeX OpenRouter gateway, `api/src/llm.ts`) runs async; results are cached in
  `alerts` and pushed over SSE. Every LLM call: 10 s timeout, 1 retry, template fallback.
- Demo clock: `DEMO_NOW` freezes time (Thu 5 Dec 2024 14:32 IST matches the designs). Shift 08:00–17:00 IST, Mon–Sat.
- Seed data must match the Stitch designs (Sharada Precision Works, #482 Steel flange 80mm, M-01..M-05, Ravi, Prakash Shetty).

## Workflow
- After every phase: `npm run typecheck && npm run lint && npm test` all green, then commit. Never move on with red tests.
