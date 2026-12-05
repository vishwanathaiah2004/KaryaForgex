/**
 * Connectivity check for Hey Koala webCall (PRD section 9).
 * Prints only status, response keys and whether a token came back. Never prints the key or the token.
 */
import { randomUUID } from 'node:crypto';
import { loadEnv } from '../src/env.js';

const e = loadEnv();
if (!e.HEYKOALA_API_KEY) {
  console.error('HEYKOALA_API_KEY is missing in api/.env');
  process.exit(1);
}

const callId = randomUUID();
const body = {
  participant_name: 'Connectivity Test',
  participant_identity: callId,
  webhook_url: `${e.PUBLIC_API_URL}/hk/webhook?k=${encodeURIComponent(e.WEBHOOK_SECRET)}`,
  metadata: { callId, role: 'supervisor', personId: 'p-ravi' },
  noise_cancellation: true,
  noise_cancellation_provider: 'krisp_viva',
  noise_cancellation_level: 75,
};

const started = Date.now();
const res = await fetch(e.HEYKOALA_WEBCALL_URL, {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'X-API-Key': e.HEYKOALA_API_KEY },
  body: JSON.stringify(body),
  signal: AbortSignal.timeout(15000),
});
const text = await res.text();
let json: Record<string, unknown> | undefined;
try {
  json = JSON.parse(text);
} catch {
  /* not json */
}
console.log(`HTTP ${res.status} in ${Date.now() - started} ms`);
if (json) {
  const describe = (v: unknown) =>
    typeof v === 'string' ? `string(${v.length})` : Array.isArray(v) ? 'array' : typeof v;
  console.log('response keys:', Object.fromEntries(Object.entries(json).map(([k, v]) => [k, describe(v)])));
  if (typeof json.room_name === 'string') console.log('room_name:', json.room_name);
  if (!res.ok) console.log('error body:', JSON.stringify(json).slice(0, 300));
} else {
  console.log('non-JSON body (first 200 chars):', text.slice(0, 200));
}

// Verify the STT / LLM / TTS choices from PRD section 9 against the documented catalog endpoints.
const base = new URL(e.HEYKOALA_WEBCALL_URL).origin;
async function catalog(path: string, needle: string) {
  try {
    const r = await fetch(base + path, { headers: { 'X-API-Key': e.HEYKOALA_API_KEY! }, signal: AbortSignal.timeout(10000) });
    const t = await r.text();
    console.log(`catalog ${path}: HTTP ${r.status}, contains ${JSON.stringify(needle)}: ${t.includes(needle)}`);
    return t;
  } catch (err) {
    console.log(`catalog ${path}: failed (${(err as Error).name})`);
    return '';
  }
}
await catalog('/providers/stt/sarvam/models', 'saaras:v3');
await catalog('/providers/llm/inference/models', 'openai/gpt-5.4-mini');
const voices = await catalog('/providers/tts/sarvam/voices?model=bulbul:v3', 'shubh');
if (process.argv.includes('--dump')) console.log(voices.slice(0, 1500));
process.exitCode = res.ok ? 0 : 1;
