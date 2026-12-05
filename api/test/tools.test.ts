import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { freshApp, startCall, PIN, K } from './helpers.js';
import { subscribe, type HubEvent } from '../src/events.js';
import { signCallToken } from '../src/security.js';
import { hooks } from '../src/service.js';

let ctx: ReturnType<typeof freshApp>;
beforeEach(() => {
  ctx = freshApp();
  hooks.onWorsened = () => {};
  hooks.onCallEnded = () => {};
});

describe('call start', () => {
  it('requires the demo PIN', async () => {
    expect((await request(ctx.app).post('/api/calls/start').send({ role: 'supervisor' })).status).toBe(401);
    expect((await request(ctx.app).post('/api/calls/start').set('x-demo-pin', '0000').send({ role: 'supervisor' })).status).toBe(401);
  });
  it('validates role', async () => {
    expect((await request(ctx.app).post('/api/calls/start').set('x-demo-pin', PIN).send({ role: 'admin' })).status).toBe(422);
  });
  it('returns only token, room_name, callId to the browser', async () => {
    const res = await request(ctx.app).post('/api/calls/start').set('x-demo-pin', PIN).send({ role: 'supervisor' });
    expect(res.status).toBe(200);
    expect(Object.keys(res.body).sort()).toEqual(['callId', 'room_name', 'token']);
  });
});

describe('/hk/webhook', () => {
  it('rejects a bad k', async () => {
    const { callId } = await startCall(ctx.app, 'supervisor');
    expect((await request(ctx.app).post('/hk/webhook?k=wrong').send({ metadata: { callId } })).status).toBe(401);
    expect((await request(ctx.app).post('/hk/webhook').send({ metadata: { callId } })).status).toBe(401);
  });
  it('rejects an unknown callId', async () => {
    const res = await request(ctx.app).post(`/hk/webhook?k=${K}`).send({ metadata: { callId: '7d1f0c62-3a52-4c1e-9d2b-1a2b3c4d5e6f' } });
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ allow: false });
  });
  it('rejects a malformed body', async () => {
    expect((await request(ctx.app).post(`/hk/webhook?k=${K}`).send({ metadata: { callId: 'not-a-uuid' } })).status).toBe(422);
  });
  it('builds the full supervisor agent config (PRD section 9)', async () => {
    const { config } = await startCall(ctx.app, 'supervisor');
    expect(config.first_message).toBe('Namaskara! Which order are you updating?');
    expect(config.tts_config.config.target_language_code).toBe('en-IN');
    expect(config.stt_config).toEqual({ provider: 'sarvam', config: { model: 'saaras:v3', language: 'unknown' } });
    expect(config.llm_config).toEqual({ provider: 'inference', config: { model: 'openai/gpt-5.4-mini', temperature: 0.3 } });
    expect(config.tts_config.config).toMatchObject({ model: 'bulbul:v3', speaker: 'shubh' });
    expect(config.vad_config.activation_threshold).toBe(0.6);
    expect(config.call_event_webhook.webhook_url).toBe(`https://example.test/hk/events?k=${K}`);
    expect(config.tools.map((t: { name: string }) => t.name)).toEqual(['log_progress', 'report_issue', 'get_order_status', 'get_my_next_task']);
    expect(config.system_prompt).toContain('#482 Steel flange 80mm');
    expect(config.system_prompt).toContain('M-02');
  });
  it('accepts metadata sent as a JSON string', async () => {
    const { callId } = await startCall(ctx.app, 'supervisor');
    const res = await request(ctx.app).post(`/hk/webhook?k=${K}`).send({ metadata: JSON.stringify({ callId }) });
    expect(res.status).toBe(200);
  });
});

describe('/tools auth', () => {
  it('401 without a token', async () => {
    const res = await request(ctx.app).post('/tools/log-progress').send({ order_id: '482', qty_done_total: 300 });
    expect(res.status).toBe(401);
    expect(res.body.say).toBeTruthy();
  });
  it('401 with a forged or tampered token', async () => {
    const { token } = await startCall(ctx.app, 'supervisor');
    const tampered = token.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A'));
    expect((await request(ctx.app).post('/tools/log-progress').set('x-call-token', tampered).send({ order_id: '482', qty_done_total: 300 })).status).toBe(401);
    expect((await request(ctx.app).post('/tools/log-progress').set('x-call-token', 'abc').send({})).status).toBe(401);
  });
  it('401 for a validly signed token whose call does not exist', async () => {
    const forged = signCallToken('7d1f0c62-3a52-4c1e-9d2b-1a2b3c4d5e6f', 'supervisor', Date.now() + 60_000);
    expect((await request(ctx.app).post('/tools/log-progress').set('x-call-token', forged).send({ order_id: '482', qty_done_total: 300 })).status).toBe(401);
  });
  it('401 for an expired token', async () => {
    const expired = signCallToken('7d1f0c62-3a52-4c1e-9d2b-1a2b3c4d5e6f', 'supervisor', Date.now() - 1000);
    expect((await request(ctx.app).post('/tools/log-progress').set('x-call-token', expired).send({})).status).toBe(401);
  });
  it('403 when an owner token calls a supervisor tool', async () => {
    const { token } = await startCall(ctx.app, 'owner');
    const res = await request(ctx.app).post('/tools/log-progress').set('x-call-token', token).send({ order_id: '482', qty_done_total: 300 });
    expect(res.status).toBe(403);
  });
});

describe('/tools validation (422)', () => {
  it('unknown order id', async () => {
    const { token } = await startCall(ctx.app, 'supervisor');
    const res = await request(ctx.app).post('/tools/log-progress').set('x-call-token', token).send({ order_id: '999', qty_done_total: 300 });
    expect(res.status).toBe(422);
    expect(res.body.say).toMatch(/Valid orders/);
  });
  it('quantity going backwards or overshooting', async () => {
    const { token } = await startCall(ctx.app, 'supervisor');
    const back = await request(ctx.app).post('/tools/log-progress').set('x-call-token', token).send({ order_id: '482', qty_done_total: 100 });
    expect(back.status).toBe(422);
    expect(back.body.say).toMatch(/250 already logged/);
    const over = await request(ctx.app).post('/tools/log-progress').set('x-call-token', token).send({ order_id: '482', qty_done_total: 801 });
    expect(over.status).toBe(422);
  });
  it('bad machine and severity', async () => {
    const { token } = await startCall(ctx.app, 'supervisor');
    expect((await request(ctx.app).post('/tools/report-issue').set('x-call-token', token).send({ machine_id: 'M-09', description: 'x', severity: 'high' })).status).toBe(422);
    expect((await request(ctx.app).post('/tools/report-issue').set('x-call-token', token).send({ machine_id: 'M-02', description: 'x', severity: 'urgent' })).status).toBe(422);
  });
  it('rejects bodies over 50 kB', async () => {
    const { token } = await startCall(ctx.app, 'supervisor');
    const res = await request(ctx.app).post('/tools/log-progress').set('x-call-token', token).send({ order_id: '482', qty_done_total: 300, note: 'x'.repeat(60_000) });
    expect(res.status).toBe(413);
  });
});

describe('/tools happy path', () => {
  it('log_progress + report_issue write the DB, emit SSE and trigger async reasoning', async () => {
    const { token, callId } = await startCall(ctx.app, 'supervisor');
    const events: HubEvent[] = [];
    const off = subscribe((e) => events.push(e));
    const worsened: string[] = [];
    hooks.onWorsened = (id) => worsened.push(id);
    await request(ctx.app).post(`/api/calls/${callId}/transcript`).set('x-demo-pin', PIN).send({ speaker: 'user', text: '482 mooru nooru aaytu, machine 2 down', segment_id: 's1', final: true });

    const t0 = Date.now();
    const a = await request(ctx.app).post('/tools/log-progress').set('x-call-token', token).send({ order_id: '#482', qty_done_total: '300' });
    expect(Date.now() - t0).toBeLessThan(500);
    expect(a.status).toBe(200);
    expect(a.body).toMatchObject({ ok: true, order_id: '482', status: 'amber' });
    expect(a.body.say).toMatch(/Logged 300 of 800 on order 482/);

    const b = await request(ctx.app).post('/tools/report-issue').set('x-call-token', token).send({ machine_id: 'machine 2', description: 'spindle bearing seized, machine down', severity: 'high', order_id: '482' });
    expect(b.status).toBe(200);
    expect(b.body.machine_down).toBe(true);
    expect(b.body.say).toMatch(/M-02 is down.*482 is now at risk/);
    off();

    const { q } = ctx.d;
    expect(q.order.get('482')).toMatchObject({ qty_done: 300, status: 'red', risk_reason: 'machine down', forecast_at: null });
    expect(q.machine.get('M-02')?.status).toBe('down');
    const log = q.logsForCall.all(callId)[0]!;
    expect(log).toMatchObject({ qty_done_total: 300, delta: 50, source: 'voice', reported_by: 'p-ravi', note: '482 mooru nooru aaytu, machine 2 down' });
    expect(q.issuesForCall.all(callId)).toHaveLength(1);

    const states = events.filter((e) => e.type === 'state');
    expect(states.length).toBeGreaterThanOrEqual(2);
    const last = states.at(-1)!.data as { orders: { id: string; status: string }[] };
    expect(last.orders.find((o) => o.id === '482')?.status).toBe('red');
    expect(events.some((e) => e.type === 'transcript')).toBe(true);

    await new Promise((r) => setImmediate(r));
    expect(worsened).toEqual(['482']);
  });

  it('get_order_status by path (and query fallback)', async () => {
    const { token } = await startCall(ctx.app, 'supervisor');
    const res = await request(ctx.app).get('/tools/order-status/482').set('x-call-token', token);
    expect(res.status).toBe(200);
    expect(res.body.say).toMatch(/Order 482: 250 of 800 done on M-02/);
    const q = await request(ctx.app).get('/tools/order-status?order_id=477').set('x-call-token', token);
    expect(q.body.order_id).toBe('477');
  });

  it('accepts args wrapped in {arguments}', async () => {
    const { token } = await startCall(ctx.app, 'supervisor');
    const res = await request(ctx.app).post('/tools/log-progress').set('x-call-token', token).send({ arguments: JSON.stringify({ order_id: '471', qty_done_total: 400 }) });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('green');
  });
});

describe('/hk/events', () => {
  it('room_finished ends the call and triggers the summary once', async () => {
    const { callId, start } = await startCall(ctx.app, 'supervisor');
    const ended: string[] = [];
    hooks.onCallEnded = (id) => ended.push(id);
    expect((await request(ctx.app).post('/hk/events?k=bad').send({ event: 'room_finished' })).status).toBe(401);
    await request(ctx.app).post(`/hk/events?k=${K}`).send({ event: 'room_finished', room_name: start.room_name });
    await request(ctx.app).post(`/api/calls/${callId}/end`).set('x-demo-pin', PIN);
    await new Promise((r) => setImmediate(r));
    expect(ended).toEqual([callId]);
    expect(ctx.d.q.call.get(callId)?.ended_at).toBeTruthy();
    // ended calls cannot fetch config again
    expect((await request(ctx.app).post(`/hk/webhook?k=${K}`).send({ metadata: { callId } })).status).toBe(404);
  });
});

describe('dashboard API', () => {
  it('GET /api/state requires the PIN and returns the read model', async () => {
    expect((await request(ctx.app).get('/api/state')).status).toBe(401);
    const res = await request(ctx.app).get('/api/state').set('x-demo-pin', PIN);
    expect(res.status).toBe(200);
    expect(res.body.orders).toHaveLength(6);
    expect(res.body.stats).toMatchObject({ machinesRunning: 5, machinesTotal: 5, ordersDueThisWeek: 6 });
    expect(JSON.stringify(res.body)).not.toContain('token_hash');
  });
});
