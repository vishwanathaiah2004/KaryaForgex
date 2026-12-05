import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import { freshApp, startCall, PIN, K } from './helpers.js';
import { env } from '../src/env.js';
import { now } from '../src/clock.js';
import { llmUsage, OPENROUTER_URL } from '../src/llm.js';
import { computeOptions } from '../src/options.js';
import { generateAlert, summarizeEndedCall } from '../src/alerts.js';
import { logProgress, reportIssue } from '../src/service.js';
import { subscribe, type HubEvent } from '../src/events.js';
import { fmtDateTime } from '../src/format.js';

let ctx: ReturnType<typeof freshApp>;
function demoUpdate() {
  logProgress({ orderId: '482', qty: 300, personId: 'p-ravi', callId: null, note: null });
  reportIssue({ machineId: 'M-02', description: 'spindle bearing seized, machine down', severity: 'high', orderId: '482', personId: 'p-ravi', callId: null });
}
function toolResponse(args: unknown, extra: Record<string, unknown> = {}) {
  return new Response(JSON.stringify({
    model: 'anthropic/claude-haiku-5.5', provider: 'Amazon Bedrock',
    usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 },
    choices: [{ message: { tool_calls: [{ function: { name: extra.name ?? 'risk_alert', arguments: JSON.stringify(args) } }] } }],
  }), { status: 200, headers: { 'content-type': 'application/json' } });
}
const goodAlert = {
  headline: 'Order #482 will miss Monday: M-02 is down',
  cause: 'M-02 spindle bearing seized; 500 pieces left with no running machine.',
  recommendation: { action: 'overtime', detail: 'Move to M-04 with 2h overtime, ships Mon 15:55 for ₹1,600.' },
  spoken_brief: 'Prakash sir, order 482 is at risk because M-02 is down. Moving it to M-04 with two hours overtime ships Monday 3:55 PM for 1,600 rupees. Shall I approve?',
};

beforeEach(() => {
  ctx = freshApp(); // installs the real reasoning hooks
  vi.restoreAllMocks();
});
afterEach(() => {
  env().OPENROUTER_API_KEY = undefined;
  vi.unstubAllGlobals();
});

describe('deterministic recovery options', () => {
  it('recommends move to M-04 + 2h overtime; holding for repair slips to Wed 9 Dec', () => {
    demoUpdate();
    const { q } = ctx.d;
    const opts = computeOptions(q.order.get('482')!, q.machines.all(), q.orders.all(), now());
    const rec = opts.find((o) => o.recommended)!;
    expect(rec).toMatchObject({ action: 'overtime', label: 'Move to M-04 + 2h overtime', machine_id: 'M-04', cost_inr: 1600, on_time: true });
    expect(fmtDateTime(rec.forecast_at!)).toBe('Mon 7 Dec, 15:55');
    const hold = opts.find((o) => o.action === 'notify_buyer')!;
    expect(fmtDateTime(hold.forecast_at!)).toMatch(/^Wed 9 Dec/);
    expect(hold.on_time).toBe(false);
  });
});

describe('explainRisk via alerts pipeline', () => {
  it('without an API key: template alert, never empty', async () => {
    demoUpdate();
    const id = await generateAlert('482');
    const a = ctx.d.q.alert.get(id!)!;
    expect(a).toMatchObject({ order_id: '482', level: 'red', source: 'template', recommended_action: 'overtime' });
    expect(a.headline).toContain('Wed 9 Dec');
    expect(a.spoken_brief.split(/\s+/).length).toBeLessThanOrEqual(45);
  });

  it('LLM success: pinned to Bedrock, forced tool, validated, upgraded in place and pushed over SSE', async () => {
    env().OPENROUTER_API_KEY = 'test-key';
    const fetchMock = vi.fn(async () => toolResponse(goodAlert));
    vi.stubGlobal('fetch', fetchMock);
    const events: HubEvent[] = [];
    const off = subscribe((e) => events.push(e));
    demoUpdate();
    const id = await generateAlert('482');
    off();
    const a = ctx.d.q.alert.get(id!)!;
    expect(a).toMatchObject({ source: 'llm', headline: goodAlert.headline, recommended_action: 'overtime' });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(OPENROUTER_URL);
    const body = JSON.parse(String(init.body));
    expect(body.provider).toEqual({ order: ['amazon-bedrock'], allow_fallbacks: false });
    expect(body.tool_choice).toEqual({ type: 'function', function: { name: 'risk_alert' } });
    expect(body.max_tokens).toBeLessThanOrEqual(400);
    expect(body.temperature).toBe(0.2);
    expect((init.headers as Record<string, string>)['X-Title']).toBe('KaryaAI');
    expect(events.filter((e) => e.type === 'alert')).toHaveLength(2); // template first, then LLM upgrade
  });

  it('provider error: retries once without the provider pin', async () => {
    env().OPENROUTER_API_KEY = 'test-key';
    const before = llmUsage.providerPinFailures;
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: 'No endpoints found for provider', metadata: { provider_name: 'Amazon Bedrock' } } }), { status: 404 }))
      .mockResolvedValueOnce(toolResponse(goodAlert));
    vi.stubGlobal('fetch', fetchMock);
    demoUpdate();
    const id = await generateAlert('482');
    expect(ctx.d.q.alert.get(id!)!.source).toBe('llm');
    expect(JSON.parse(String((fetchMock.mock.calls[1] as [string, RequestInit])[1].body)).provider).toBeUndefined();
    expect(llmUsage.providerPinFailures).toBe(before + 1);
  });

  it('schema violation (spoken brief > 45 words) falls back to the template', async () => {
    env().OPENROUTER_API_KEY = 'test-key';
    vi.stubGlobal('fetch', vi.fn(async () => toolResponse({ ...goodAlert, spoken_brief: 'word '.repeat(60) })));
    demoUpdate();
    const id = await generateAlert('482');
    expect(ctx.d.q.alert.get(id!)!.source).toBe('template');
  });

  it('invalid action / timeout fall back to the template', async () => {
    env().OPENROUTER_API_KEY = 'test-key';
    vi.stubGlobal('fetch', vi.fn(async () => { throw new DOMException('The operation was aborted due to timeout', 'TimeoutError'); }));
    demoUpdate();
    const id = await generateAlert('482');
    expect(ctx.d.q.alert.get(id!)!.source).toBe('template');
  });
});

describe('end to end through a voice tool', () => {
  it('report_issue responds fast; the alert appears asynchronously', async () => {
    const { token } = await startCall(ctx.app, 'supervisor');
    const H = { 'x-call-token': token };
    await request(ctx.app).post('/tools/log-progress').set(H).send({ order_id: '482', qty_done_total: 300 });
    const t0 = Date.now();
    const res = await request(ctx.app).post('/tools/report-issue').set(H).send({ machine_id: 'M-02', description: 'machine 2 is down', severity: 'high', order_id: '482' });
    expect(Date.now() - t0).toBeLessThan(500);
    expect(res.status).toBe(200);
    await vi.waitFor(() => expect(ctx.d.q.latestOpenAlert.get()?.order_id).toBe('482'));
    const state = await request(ctx.app).get('/api/state').set('x-demo-pin', PIN);
    const o = state.body.orders.find((x: { id: string }) => x.id === '482');
    expect(o.status).toBe('red');
    expect(fmtDateTime(o.projected_at)).toMatch(/^Wed 9 Dec/);
    expect(state.body.alerts[0].options).toHaveLength(4);
    expect(state.body.reasoning).toBe('Reasoning: Claude Haiku 5.5 on AWS Bedrock');
    // owner call opens with the cached brief
    const owner = await startCall(ctx.app, 'owner');
    expect(owner.config.first_message).toBe(ctx.d.q.latestOpenAlert.get()!.spoken_brief);
  });
});

describe('summarizeCall', () => {
  it('stores a summary when a call ends', async () => {
    const { callId, token, start } = await startCall(ctx.app, 'supervisor');
    await request(ctx.app).post(`/api/calls/${callId}/transcript`).set('x-demo-pin', PIN).send({ speaker: 'user', text: 'Order 482, 300 done', segment_id: 'a', final: true });
    await request(ctx.app).post('/tools/log-progress').set('x-call-token', token).send({ order_id: '482', qty_done_total: 300 });
    await request(ctx.app).post(`/hk/events?k=${K}`).send({ event: 'room_finished', room_name: start.room_name });
    await vi.waitFor(() => expect(ctx.d.q.call.get(callId)?.summary).toBeTruthy());
    expect(ctx.d.q.call.get(callId)!.summary).toContain('#482 at 300 pcs');
  });
  it('summarizeEndedCall uses the LLM when available', async () => {
    env().OPENROUTER_API_KEY = 'test-key';
    vi.stubGlobal('fetch', vi.fn(async () => toolResponse({ summary: 'Ravi logged 300 on #482 and reported M-02 down.', missed_updates: [], follow_ups: ['Get M-02 bearing replaced'] }, { name: 'shift_summary' })));
    const { callId } = await startCall(ctx.app, 'supervisor');
    ctx.d.q.upsertTranscript.run({ call_id: callId, speaker: 'user', text: '482 300 done', at: now().toISOString(), segment_id: 'x' });
    await summarizeEndedCall(callId);
    const c = ctx.d.q.call.get(callId)!;
    expect(c.summary).toBe('Ravi logged 300 on #482 and reported M-02 down.');
    expect(JSON.parse(c.summary_json!).source).toBe('llm');
  });
});
