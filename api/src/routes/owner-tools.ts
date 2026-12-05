/** Owner tools: get_at_risk_orders, approve_action, ask_factory, create_order. Owner-role tokens only. */
import { Router } from 'express';
import { db, type CallRow } from '../db.js';
import { requireCallToken } from '../security.js';
import { ApproveActionBody, AskFactoryBody, CreateOrderBody, toolArgs, reject422 } from '../validation.js';
import { approveAction, createOrder } from '../service.js';
import { askFactory } from '../reasoning.js';
import { alertView, buildState } from '../state.js';

import { fmtDateTime, STATUS_WORDS } from '../format.js';
import type { RecoveryOption, Action } from '../options.js';
import { log } from '../log.js';

export function ownerToolsRouter() {
  const r = Router();
  const owner = requireCallToken('owner');

  r.get('/at-risk', owner, (_req, res) => {
    const { q } = db();
    const risky = q.orders.all().filter((o) => o.status !== 'green');
    if (risky.length === 0) return res.json({ ok: true, say: 'No orders are at risk right now.', orders: [] });
    const orders = risky.map((o) => {
      const a = q.latestOpenAlertForOrder.get(o.id);
      const view = a ? alertView(a) : null;
      const rec = (view?.options as RecoveryOption[] | undefined)?.find((x) => x.recommended);
      return { order_id: o.id, status: o.status, reason: o.risk_reason, brief: a?.spoken_brief ?? null, recommended: rec ? { action: rec.action, label: rec.label, forecast: rec.forecast_at ? fmtDateTime(rec.forecast_at) : null, cost_inr: rec.cost_inr } : null };
    });
    const first = orders[0]!;
    const say = first.brief ??
      `Order ${first.order_id} is ${STATUS_WORDS[first.status]}${first.recommended ? `. Suggest ${first.recommended.label}` : ''}.`;
    res.json({ ok: true, say: risky.length > 1 ? `${risky.length} orders need attention. ${say}` : say, orders });
  });

  r.post('/approve-action', owner, (req, res) => {
    const call = res.locals.call as CallRow;
    const parsed = ApproveActionBody.safeParse(toolArgs(req));
    if (!parsed.success) return reject422(res, parsed.error);
    const out = approveAction(parsed.data.order_id, parsed.data.action as Action, call.id);
    log.info('tool_approve_action', { callId: call.id, orderId: parsed.data.order_id, action: parsed.data.action, ok: out.ok });
    if (!out.ok) return res.status(out.status).json({ ok: false, say: out.say });
    res.json(out);
  });

  r.post('/ask-factory', owner, async (req, res) => {
    const call = res.locals.call as CallRow;
    const parsed = AskFactoryBody.safeParse(toolArgs(req));
    if (!parsed.success) return res.status(422).json({ ok: false, say: 'Please ask a short question.', field: 'question' });
    const s = buildState();
    const facts = {
      now: fmtDateTime(s.now),
      orders: s.orders.map((o) => ({ id: o.id, buyer: o.buyer, part: o.part, done: o.qty_done, total: o.qty_total, machine: o.machine_id, machine_status: o.machine_status, due: fmtDateTime(o.due_at), status: STATUS_WORDS[o.status], forecast: o.projected_at ? fmtDateTime(o.projected_at) : null, supervisor: o.supervisor_name, rate_per_hr: Math.round(o.actual_rate) })),
      machines: s.machines.map((m) => ({ id: m.id, name: m.name, status: m.status, down_reason: m.down_reason })),
      open_alerts: s.alerts.filter((a) => !a.decision).map((a) => ({ order: a.order_id, headline: a.headline, recommendation: a.recommendation })),
      decisions: s.alerts.filter((a) => a.decision).map((a) => ({ order: a.order_id, decision: a.decision })),
      stats: s.stats,
    };
    const red = s.orders.filter((o) => o.status === 'red').map((o) => o.id);
    const fallback = `I can't reach the reasoning service right now. ${s.orders.length} orders, ${red.length ? `at risk: ${red.join(', ')}` : 'none at risk'}, ${s.stats.machinesRunning} of ${s.stats.machinesTotal} machines running.`;
    const t0 = Date.now();
    const { answer, source } = await askFactory(parsed.data.question, facts, fallback);
    log.info('tool_ask_factory', { callId: call.id, source, ms: Date.now() - t0 });
    res.json({ ok: true, say: answer, source });
  });

  r.post('/create-order', owner, (req, res) => {
    const call = res.locals.call as CallRow;
    const parsed = CreateOrderBody.safeParse(toolArgs(req));
    if (!parsed.success) return reject422(res, parsed.error);
    const d = parsed.data;
    const out = createOrder({ id: d.order_id, buyer: d.buyer, part: d.part, qty_total: d.qty_total, due_at: d.due_date, machine_id: d.machine_id });
    log.info('tool_create_order', { callId: call.id, orderId: d.order_id });
    res.json(out);
  });

  return r;
}


