import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import { freshApp, startCall, PIN, K } from './helpers.js';
import { env } from '../src/env.js';
import { createApp } from '../src/app.js';
import { hooks } from '../src/service.js';
import { subscribe, type HubEvent } from '../src/events.js';
import { fmtDateTime } from '../src/format.js';

let ctx: ReturnType<typeof freshApp>;
beforeEach(() => {
  ctx = freshApp();
});
afterEach(() => {
  env().OPENROUTER_API_KEY = undefined;
  env().DEBUG_VOICE = false;
  delete process.env.LOG_IN_TESTS;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function supervisorBreakdown() {
  const sup = await startCall(ctx.app, 'supervisor');
  const H = { 'x-call-token': sup.token };
  await request(ctx.app).post('/tools/log-progress').set(H).send({ order_id: '482', qty_done_total: 300 });
  await request(ctx.app).post('/tools/report-issue').set(H).send({ machine_id: 'M-02', description: 'machine 2 is down', severity: 'high', order_id: '482' });
  await vi.waitFor(() => expect(ctx.d.q.latestOpenAlert.get()).toBeTruthy());
  return sup;
}

describe('language pass-through', () => {
  it('kn: Kannada TTS + Kannada greeting; STT stays unknown', async () => {
    const res = await request(ctx.app).post('/api/calls/start').set('x-demo-pin', PIN).send({ role: 'supervisor', language: 'kn' });
    const hook = await request(ctx.app).post(`/hk/webhook?k=${K}`).send({ metadata: { callId: res.body.callId } });
    expect(hook.body.tts_config.config.target_language_code).toBe('kn-IN');
    expect(hook.body.stt_config.config.language).toBe('unknown');
    expect(hook.body.first_message).toBe('ನಮಸ್ಕಾರ! ಯಾವ ಆರ್ಡರ್ ಅಪ್‌ಡೇಟ್ ಮಾಡ್ತೀರಾ?');
    expect(hook.body.system_prompt).toMatch(/Reply in the caller's language\. The caller picked Kannada/);
  });
  it('hi owner: Hindi TTS, greeting prefix', async () => {
    const res = await request(ctx.app).post('/api/calls/start').set('x-demo-pin', PIN).send({ role: 'owner', language: 'hi' });
    const hook = await request(ctx.app).post(`/hk/webhook?k=${K}`).send({ metadata: { callId: res.body.callId } });
    expect(hook.body.tts_config.config.target_language_code).toBe('hi-IN');
    expect(hook.body.first_message).toMatch(/^नमस्ते सर/);
    expect(hook.body.tools.map((t: { name: string }) => t.name)).toEqual(['get_at_risk_orders', 'approve_action', 'ask_factory', 'create_order']);
  });
  it('rejects unknown languages', async () => {
    expect((await request(ctx.app).post('/api/calls/start').set('x-demo-pin', PIN).send({ role: 'owner', language: 'fr' })).status).toBe(422);
  });
  it('prompt carries the voice-quality rules', async () => {
    const { config } = await startCall(ctx.app, 'supervisor');
    expect(config.system_prompt).toMatch(/under 15 words/);
    expect(config.system_prompt).toMatch(/read the numbers back ONCE.*call the tool IMMEDIATELY/);
    expect(config.system_prompt).toMatch(/"repeat".*"cancel".*"bye"/);
    expect(config.vad_config).toMatchObject({ activation_threshold: 0.6, min_interruption_words: 0 });
  });
});

describe('get_my_next_task', () => {
  it('follows the order through breakdown and approval', async () => {
    const sup = await startCall(ctx.app, 'supervisor');
    const H = { 'x-call-token': sup.token };
    const a = await request(ctx.app).get('/tools/my-next-task').set(H);
    expect(a.body).toMatchObject({ ok: true, order_id: '482' });
    await supervisorBreakdown();
    const b = await request(ctx.app).get('/tools/my-next-task').set(H);
    expect(b.body.say).toMatch(/M-02 is down/);
    const owner = await startCall(ctx.app, 'owner');
    await request(ctx.app).post('/tools/approve-action').set('x-call-token', owner.token).send({ order_id: '482', action: 'overtime' });
    const c = await request(ctx.app).get('/tools/my-next-task').set(H);
    expect(c.body.say).toMatch(/Order 482: run it on M-04 with 2 hours overtime today, as approved/);
  });
  it('owner token gets 403', async () => {
    const owner = await startCall(ctx.app, 'owner');
    expect((await request(ctx.app).get('/tools/my-next-task').set('x-call-token', owner.token)).status).toBe(403);
  });
});

describe('owner tools', () => {
  it('get_at_risk_orders: speakable list with the cached brief', async () => {
    await supervisorBreakdown();
    const owner = await startCall(ctx.app, 'owner');
    const res = await request(ctx.app).get('/tools/at-risk').set('x-call-token', owner.token);
    expect(res.status).toBe(200);
    expect(res.body.orders[0]).toMatchObject({ order_id: '482', status: 'red', recommended: { action: 'overtime', cost_inr: 1600 } });
    expect(res.body.say).toMatch(/2 orders need attention/);
  });

  it('approve_action: supervisor token 403, bad action 422', async () => {
    const sup = await supervisorBreakdown();
    expect((await request(ctx.app).post('/tools/approve-action').set('x-call-token', sup.token).send({ order_id: '482', action: 'overtime' })).status).toBe(403);
    const owner = await startCall(ctx.app, 'owner');
    expect((await request(ctx.app).post('/tools/approve-action').set('x-call-token', owner.token).send({ order_id: '482', action: 'drop_table' })).status).toBe(422);
  });

  it('approve_action: applies the plan, records the decision, recomputes, emits SSE; second approval is refused', async () => {
    await supervisorBreakdown();
    const owner = await startCall(ctx.app, 'owner');
    expect(owner.config.first_message).toMatch(/482/);
    const events: HubEvent[] = [];
    const off = subscribe((e) => events.push(e));
    const t0 = Date.now();
    const res = await request(ctx.app).post('/tools/approve-action').set('x-call-token', owner.token).send({ order_id: '482', action: 'Over time' });
    expect(Date.now() - t0).toBeLessThan(500);
    off();
    expect(res.status).toBe(200);
    expect(res.body.say).toBe('Approved: Move to M-04 + 2h overtime. New forecast Monday 3:55 PM, on time.');
    const o = ctx.d.q.order.get('482')!;
    expect(o).toMatchObject({ machine_id: 'M-04', status: 'amber', overtime_hours: 2 });
    expect(fmtDateTime(o.forecast_at!)).toBe('Mon 7 Dec, 15:55');
    const alert = ctx.d.q.alerts.all().find((a) => a.order_id === '482')!;
    expect(alert).toMatchObject({ decision: 'overtime', decided_call_id: owner.callId });
    expect(events.map((e) => e.type)).toEqual(expect.arrayContaining(['state', 'decision']));
    const again = await request(ctx.app).post('/tools/approve-action').set('x-call-token', owner.token).send({ order_id: '482', action: 'overtime' });
    expect(again.status).toBe(409);
  });

  it('ask_factory: fallback without LLM, 422 over 200 chars, grounded LLM answer when available', async () => {
    const owner = await startCall(ctx.app, 'owner');
    const H = { 'x-call-token': owner.token };
    const fb = await request(ctx.app).post('/tools/ask-factory').set(H).send({ question: 'Which machines are running?' });
    expect(fb.body).toMatchObject({ ok: true, source: 'template' });
    expect(fb.body.say).toMatch(/5 of 5 machines running/);
    expect((await request(ctx.app).post('/tools/ask-factory').set(H).send({ question: 'x'.repeat(201) })).status).toBe(422);

    env().OPENROUTER_API_KEY = 'test-key';
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      choices: [{ message: { tool_calls: [{ function: { name: 'answer', arguments: JSON.stringify({ answer: 'All five machines are running. Order 482 is on watch.' }) } }] } }],
    }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const llm = await request(ctx.app).post('/tools/ask-factory').set(H).send({ question: 'Which machines are running?' });
    expect(llm.body).toMatchObject({ ok: true, source: 'llm', say: 'All five machines are running. Order 482 is on watch.' });
    const sent = JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(sent.messages[1].content).toContain('Steel flange 80mm'); // grounded in factory data
  });

  it('create_order: validates every field, rejects duplicates, past dates and Sundays; new id becomes usable', async () => {
    const owner = await startCall(ctx.app, 'owner');
    const H = { 'x-call-token': owner.token };
    const base = { order_id: '495', buyer: 'Mangala Motors', part: 'Bush 30mm', qty_total: 200, due_date: '2026-12-08', machine_id: 'M-03' };
    expect((await request(ctx.app).post('/tools/create-order').set(H).send({ ...base, order_id: '482' })).body.say).toMatch(/already exists/);
    expect((await request(ctx.app).post('/tools/create-order').set(H).send({ ...base, due_date: '2026-12-01' })).body.say).toMatch(/in the past/);
    expect((await request(ctx.app).post('/tools/create-order').set(H).send({ ...base, due_date: '2026-12-06' })).body.say).toMatch(/Sunday/);
    expect((await request(ctx.app).post('/tools/create-order').set(H).send({ ...base, machine_id: 'M-9' })).status).toBe(422);
    expect((await request(ctx.app).post('/tools/create-order').set(H).send({ ...base, qty_total: 0 })).status).toBe(422);
    const ok = await request(ctx.app).post('/tools/create-order').set(H).send(base);
    expect(ok.status).toBe(200);
    expect(ok.body.say).toMatch(/^Created order 495: 200 Bush 30mm for Mangala Motors, due Tuesday 5 PM on M-03/);
    expect(ctx.d.q.order.get('495')).toMatchObject({ qty_done: 0, due_at: new Date('2026-12-08T17:00:00+05:30').toISOString() });
    const sup = await startCall(ctx.app, 'supervisor');
    expect(sup.config.system_prompt).toContain('#495 Bush 30mm');
    const log = await request(ctx.app).post('/tools/log-progress').set('x-call-token', sup.token).send({ order_id: '495', qty_done_total: 20 });
    expect(log.status).toBe(200);
  });
});

describe('DEBUG_VOICE', () => {
  it('logs event, callId, tool, latency, status, and never the secret, token or body', async () => {
    env().DEBUG_VOICE = true;
    process.env.LOG_IN_TESTS = '1';
    const app = createApp({ startWebCall: async ({ callId }) => ({ token: 'lk-secret-token', room_name: `r-${callId}` }) });
    hooks.onWorsened = () => {};
    const lines: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((s: string) => void lines.push(String(s)));
    const { token, callId } = await startCall(app, 'supervisor');
    await request(app).post('/tools/log-progress').set('x-call-token', token).send({ order_id: '482', qty_done_total: 260, note: 'private note' });
    const dbg = lines.filter((l) => l.includes('voice_debug')).map((l) => JSON.parse(l));
    expect(dbg.map((d) => d.tool)).toEqual(['webhook', 'log_progress']);
    expect(dbg[1]).toMatchObject({ callId, status: 200, event: 'tool_call' });
    expect(typeof dbg[1].latencyMs).toBe('number');
    const all = lines.join('\n');
    expect(all).not.toContain(K);
    expect(all).not.toContain(token);
    expect(all).not.toContain('lk-secret-token');
    expect(all).not.toContain('private note');
  });
});

describe('Hey Koala tool format', () => {
  type Param = { name: string; type: string; description: string; required: boolean; location: string };
  type Tool = { name: string; description: string; method: string; url: string; headers: Record<string, string>; parameters: Param[] };
  it('every tool is {name, description, method, url, headers, parameters[]} with {name,type,description,required,location} params', async () => {
    for (const role of ['supervisor', 'owner'] as const) {
      const { config, token } = await startCall(ctx.app, role);
      for (const t of config.tools as Tool[]) {
        expect(Object.keys(t).sort()).toEqual(['description', 'headers', 'method', 'name', 'parameters', 'url']);
        expect(Array.isArray(t.parameters)).toBe(true);
        expect(t.headers['x-call-token']).toBe(token);
        expect(t.url.startsWith('https://example.test/tools/')).toBe(true);
        for (const p of t.parameters) {
          expect(Object.keys(p).sort()).toEqual(['description', 'location', 'name', 'required', 'type']);
          expect(['string', 'number', 'boolean']).toContain(p.type);
          expect(p.location).toBe(t.method === 'POST' ? 'body' : t.url.includes(`{${p.name}}`) ? 'path' : 'query');
        }
      }
    }
  });
  it('get_order_status uses a {order_id} path placeholder and the API serves it', async () => {
    const { config, token } = await startCall(ctx.app, 'supervisor');
    const t = (config.tools as Tool[]).find((x) => x.name === 'get_order_status')!;
    expect(t.method).toBe('GET');
    expect(t.url).toBe('https://example.test/tools/order-status/{order_id}');
    expect(t.parameters).toEqual([expect.objectContaining({ name: 'order_id', location: 'path', required: true })]);
    const res = await request(ctx.app).get(new URL(t.url.replace('{order_id}', '482')).pathname).set('x-call-token', token);
    expect(res.status).toBe(200);
    expect(res.body.say).toContain('482');
  });
  it('write tools tell the agent to call immediately after yes and read the say field', async () => {
    const { config } = await startCall(ctx.app, 'supervisor');
    const lp = (config.tools as Tool[]).find((x) => x.name === 'log_progress')!;
    expect(lp.description).toContain('IMMEDIATELY after the supervisor says yes');
    expect(lp.description).toContain('"say"');
    expect(lp.parameters.find((p) => p.name === 'qty_done_total')!.description).toContain('ಮುನ್ನೂರು');
    expect(config.system_prompt).toContain('Never ask for a second confirmation');
    expect(config.system_prompt).toContain('तीन सौ');
  });
});

describe('/api/debug/last-config', () => {
  it('404 unless DEBUG_VOICE; requires the PIN; returns the last config with tokens and secret redacted', async () => {
    await startCall(ctx.app, 'supervisor');
    expect((await request(ctx.app).get('/api/debug/last-config').set('x-demo-pin', PIN)).status).toBe(404);
    env().DEBUG_VOICE = true;
    const { token, callId } = await startCall(ctx.app, 'owner');
    expect((await request(ctx.app).get('/api/debug/last-config')).status).toBe(401);
    const res = await request(ctx.app).get('/api/debug/last-config').set('x-demo-pin', PIN);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ callId, role: 'owner' });
    expect(res.body.config.tools.map((t: { name: string }) => t.name)).toContain('approve_action');
    const text = JSON.stringify(res.body);
    expect(text).not.toContain(token);
    expect(text).not.toContain(K);
    expect(text).toContain('[REDACTED]');
  });
});

describe('CORS for quick tunnels', () => {
  const tunnel = 'https://categories-hampshire-thing-kenneth.trycloudflare.com';
  it('rejects a trycloudflare origin unless DEBUG_VOICE, then accepts any https *.trycloudflare.com', async () => {
    const off = await request(ctx.app).get('/health').set('origin', tunnel);
    expect(off.headers['access-control-allow-origin']).toBeUndefined();
    env().DEBUG_VOICE = true;
    const on = await request(ctx.app).get('/health').set('origin', tunnel);
    expect(on.headers['access-control-allow-origin']).toBe(tunnel);
    for (const bad of ['http://x.trycloudflare.com', 'https://evil.com', 'https://a.trycloudflare.com.evil.com', 'https://trycloudflare.com']) {
      const r = await request(ctx.app).get('/health').set('origin', bad);
      expect(r.headers['access-control-allow-origin']).toBeUndefined();
    }
  });
});
