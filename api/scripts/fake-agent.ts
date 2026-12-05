/**
 * Contract test without voice: runs the real API on a local port (in-memory DB, fake Hey Koala webCall)
 * and drives it over HTTP exactly like the Hey Koala agent would:
 *   browser start-call -> /hk/webhook (config) -> tools -> /hk/events room_finished.
 * Usage: npm run fake-agent -w api [-- --owner]   (prints latency per step; never prints tokens)
 */
import type { AddressInfo } from 'node:net';
import { randomBytes } from 'node:crypto';

// Isolated run: never touch the real DB; fill demo-only defaults if .env is incomplete.
process.env.DB_PATH = ':memory:';
process.env.DEMO_PIN ||= '2468';
process.env.PUBLIC_API_URL ||= 'http://localhost:4000';
process.env.WEB_ORIGIN ||= 'http://localhost:3000';
process.env.WEBHOOK_SECRET ||= randomBytes(24).toString('hex');
process.env.TOOL_SIGNING_SECRET ||= randomBytes(32).toString('hex');

const { env } = await import('../src/env.js');
const { createApp } = await import('../src/app.js');
const { db } = await import('../src/db.js');
const { seedDemo } = await import('../src/seed.js');
const { now } = await import('../src/clock.js');
const { subscribe } = await import('../src/events.js');

seedDemo(db(), now());
const app = createApp({ startWebCall: async ({ callId }) => ({ token: `fake-lk-${callId}`, room_name: `room-${callId.slice(0, 8)}` }) });
const server = app.listen(0);
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
const K = encodeURIComponent(env().WEBHOOK_SECRET);
const PIN = env().DEMO_PIN;

let failures = 0;
const sse: string[] = [];
subscribe((e) => sse.push(e.type));

async function step(label: string, path: string, init: RequestInit & { expect?: number } = {}) {
  const t0 = performance.now();
  const res = await fetch(base + path, { ...init, headers: { 'content-type': 'application/json', ...(init.headers ?? {}) } });
  const ms = performance.now() - t0;
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  const want = init.expect ?? 200;
  const ok = res.status === want;
  if (!ok) failures++;
  const say = typeof body.say === 'string' ? ` say="${body.say}"` : '';
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label.padEnd(34)} HTTP ${res.status} ${ms.toFixed(0).padStart(4)} ms${say}`);
  if (path.startsWith('/tools') && ms > 500) {
    failures++;
    console.log('     ^ tool slower than 500 ms');
  }
  return body;
}

async function call(role: 'supervisor' | 'owner') {
  const start = await step(`${role}: POST /api/calls/start`, '/api/calls/start', { method: 'POST', headers: { 'x-demo-pin': PIN }, body: JSON.stringify({ role }) });
  const callId = start.callId as string;
  console.log(`     browser receives keys: ${Object.keys(start).sort().join(', ')}`);
  const cfg = await step(`${role}: POST /hk/webhook`, `/hk/webhook?k=${K}`, { method: 'POST', body: JSON.stringify({ room_name: start.room_name, phone_number: null, metadata: { callId, role } }) });
  console.log(`     first_message="${cfg.first_message}" tools=${(cfg.tools as { name: string }[]).map((t) => t.name).join(',')}`);
  await step(`${role}: POST /hk/events room_started`, `/hk/events?k=${K}`, { method: 'POST', body: JSON.stringify({ event: 'room_started', room_name: start.room_name }) });
  const token = (cfg.tools as { headers: Record<string, string> }[])[0]!.headers['x-call-token']!;
  return { callId, token, room: start.room_name as string };
}

console.log(`fake-agent -> ${base} (in-memory DB, demo clock ${now().toISOString()})\n`);
await step('negative: webhook bad k', '/hk/webhook?k=nope', { method: 'POST', body: '{}', expect: 401 });
await step('negative: tool without token', '/tools/log-progress', { method: 'POST', body: '{}', expect: 401 });

const sup = await call('supervisor');
const H = { 'x-call-token': sup.token };
await step('transcript: user line', `/api/calls/${sup.callId}/transcript`, { method: 'POST', headers: { 'x-demo-pin': PIN }, body: JSON.stringify({ speaker: 'user', text: 'Order 482, 300 done, machine 2 is down.', segment_id: 'u1', final: true }) });
await step('tool get_order_status 482', '/tools/order-status/482', { headers: H });
await step('tool get_my_next_task', '/tools/my-next-task', { headers: H });
await step('tool log_progress wrong order', '/tools/log-progress', { method: 'POST', headers: H, body: JSON.stringify({ order_id: '999', qty_done_total: 300 }), expect: 422 });
await step('tool log_progress backwards', '/tools/log-progress', { method: 'POST', headers: H, body: JSON.stringify({ order_id: '482', qty_done_total: 100 }), expect: 422 });
await step('tool log_progress 482 -> 300', '/tools/log-progress', { method: 'POST', headers: H, body: JSON.stringify({ order_id: '482', qty_done_total: 300 }) });
await step('tool report_issue M-02 down', '/tools/report-issue', { method: 'POST', headers: H, body: JSON.stringify({ machine_id: 'M-02', description: 'machine 2 is down', severity: 'high', order_id: '482' }) });
await step('hk/events room_finished', `/hk/events?k=${K}`, { method: 'POST', body: JSON.stringify({ event: 'room_finished', room_name: sup.room }) });

async function waitFor<T>(label: string, fn: () => T | undefined | null, ms = 25_000): Promise<T | undefined> {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const v = fn();
    if (v) {
      console.log(`PASS ${label.padEnd(34)} after ${Date.now() - t0} ms`);
      return v;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  failures++;
  console.log(`FAIL ${label} (timed out)`);
  return undefined;
}
const alert = await waitFor('async alert (LLM or template)', () => {
  const a = db().q.latestOpenAlert.get();
  return a && (a.source === 'llm' || !env().OPENROUTER_API_KEY) ? a : undefined;
});
if (alert) {
  console.log(`     source=${alert.source} action=${alert.recommended_action}`);
  console.log(`     headline: ${alert.headline}`);
  console.log(`     brief (${alert.spoken_brief.split(/\s+/).length} words): ${alert.spoken_brief}`);
}
const summary = await waitFor('call summary', () => db().q.call.get(sup.callId)?.summary_json);
if (summary) console.log(`     ${summary}`);

console.log('\n--- owner call ---');
const own = await call('owner');
const O = { 'x-call-token': own.token };
await step('owner tool on supervisor route 403', '/tools/log-progress', { method: 'POST', headers: O, body: JSON.stringify({ order_id: '482', qty_done_total: 310 }), expect: 403 });
await step('tool get_at_risk_orders', '/tools/at-risk', { headers: O });
const t0 = performance.now();
const ask = await step('tool ask_factory (LLM, may exceed 500ms)', '/tools/ask-factory', { method: 'POST', headers: O, body: JSON.stringify({ question: 'Which machine is down and which orders does it affect?' }) });
failures -= performance.now() - t0 > 500 ? 1 : 0; // ask_factory is the one LLM-backed tool; latency is reported, not failed
console.log(`     source=${ask.source}`);
await step('tool approve_action bad action', '/tools/approve-action', { method: 'POST', headers: O, body: JSON.stringify({ order_id: '482', action: 'scrap' }), expect: 422 });
await step('tool approve_action overtime', '/tools/approve-action', { method: 'POST', headers: O, body: JSON.stringify({ order_id: '482', action: 'overtime' }) });
await step('tool approve_action again -> 409', '/tools/approve-action', { method: 'POST', headers: O, body: JSON.stringify({ order_id: '482', action: 'overtime' }), expect: 409 });
await step('tool create_order duplicate', '/tools/create-order', { method: 'POST', headers: O, body: JSON.stringify({ order_id: '482', buyer: 'X Ltd', part: 'Shaft', qty_total: 10, due_date: '2026-12-10', machine_id: 'M-03' }), expect: 422 });
await step('tool create_order past date', '/tools/create-order', { method: 'POST', headers: O, body: JSON.stringify({ order_id: '496', buyer: 'X Ltd', part: 'Shaft', qty_total: 10, due_date: '2026-11-10', machine_id: 'M-03' }), expect: 422 });
await step('tool create_order 496', '/tools/create-order', { method: 'POST', headers: O, body: JSON.stringify({ order_id: '496', buyer: 'Mangala Motors', part: 'Bush 30mm', qty_total: 200, due_date: '2026-12-09', machine_id: 'M-03' }) });
await step('owner hk/events room_finished', `/hk/events?k=${K}`, { method: 'POST', body: JSON.stringify({ event: 'room_finished', room_name: own.room }) });
const ownerSummary = await waitFor('owner call summary', () => db().q.call.get(own.callId)?.summary);
if (ownerSummary) console.log(`     ${ownerSummary}`);
const sup2 = await call('supervisor');
await step('tool get_my_next_task (after approval)', '/tools/my-next-task', { headers: { 'x-call-token': sup2.token } });

const state = await step('GET /api/state', '/api/state', { headers: { 'x-demo-pin': PIN } });
const o482 = (state.orders as { id: string; status: string; risk_reason: string; qty_done: number; projected_at: string }[]).find((o) => o.id === '482')!;
console.log(`\n#482 now: ${o482.qty_done}/800 status=${o482.status} reason="${o482.risk_reason}" projected=${o482.projected_at}`);
console.log(`SSE events emitted: ${sse.join(', ')}`);

server.close();
console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL STEPS PASSED');
process.exit(failures ? 1 : 0);
