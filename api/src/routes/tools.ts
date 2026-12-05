/** /tools/*: called by the Hey Koala agent. Each response is short JSON with a speakable `say`. Must stay < 500 ms. */
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { db, type CallRow } from '../db.js';
import { requireCallToken } from '../security.js';
import { LogProgressBody, ReportIssueBody, OrderId, toolArgs, reject422 } from '../validation.js';
import { validateQty } from '../risk.js';
import { logProgress, nextTask, reportIssue } from '../service.js';
import { STATUS_WORDS, sayDateTime } from '../format.js';
import { log } from '../log.js';
import { ownerToolsRouter } from './owner-tools.js';

function forecastWords(status: string, reason: string | null, forecastAt: string | null): string {
  const w = forecastPhrase(status, reason, forecastAt);
  return w.charAt(0).toUpperCase() + w.slice(1);
}
function forecastPhrase(status: string, reason: string | null, forecastAt: string | null): string {
  if (reason === 'complete') return 'complete';
  if (!forecastAt) return `${STATUS_WORDS[status as 'red']}, no forecast while the machine is down`;
  return `${STATUS_WORDS[status as 'red']}, forecast ${sayDateTime(forecastAt)}`;
}

/** Feed tag: EN / KN / HI, or KN+EN / HI+EN when the line mixes in Latin-script words. */
export function langTag(picked: string, text: string | null): string {
  const base = picked.toUpperCase();
  if (!text) return base;
  const native = /[ಀ-೿]/.test(text) ? 'KN' : /[ऀ-ॿ]/.test(text) ? 'HI' : null;
  const latin = /[a-z]{3,}/i.test(text);
  if (native && latin) return `${native}+EN`;
  return native ?? base;
}

export function toolsRouter() {
  const r = Router();
  r.use(rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: 'draft-7', legacyHeaders: false, message: { ok: false, say: 'Too many requests. Please wait a moment.' } }));

  const sup = requireCallToken('supervisor');

  r.post('/log-progress', sup, (req, res) => {
    const call = res.locals.call as CallRow;
    const parsed = LogProgressBody.safeParse(toolArgs(req));
    if (!parsed.success) return reject422(res, parsed.error);
    const { order_id, qty_done_total, note } = parsed.data;
    const order = db().q.order.get(order_id)!;
    const check = validateQty(order, qty_done_total);
    if (!check.ok) return res.status(422).json({ ok: false, say: check.say, field: 'qty_done_total' });
    const quote = note || db().q.lastUserLine.get(call.id)?.text || null;
    const { risk } = logProgress({ orderId: order_id, qty: qty_done_total, personId: call.person_id, callId: call.id, note: quote, lang: langTag(call.language, quote) });
    log.info('tool_log_progress', { callId: call.id, orderId: order_id });
    res.json({
      ok: true,
      say: `Logged ${qty_done_total} of ${order.qty_total} on order ${order_id}. ${forecastWords(risk.status, risk.reason, risk.forecastAt)}.`,
      order_id,
      status: risk.status,
      forecast_at: risk.forecastAt,
    });
  });

  r.post('/report-issue', sup, (req, res) => {
    const call = res.locals.call as CallRow;
    const parsed = ReportIssueBody.safeParse(toolArgs(req));
    if (!parsed.success) return reject422(res, parsed.error);
    const { machine_id, description, severity, order_id } = parsed.data;
    const { machineDown, affected } = reportIssue({ machineId: machine_id, description, severity, orderId: order_id ?? null, personId: call.person_id, callId: call.id });
    log.info('tool_report_issue', { callId: call.id, machineId: machine_id, machineDown });
    const atRisk = affected.filter((a) => a.risk.status === 'red').map((a) => a.id);
    const say = machineDown
      ? `Noted, ${machine_id} is down.${atRisk.length ? ` Order ${atRisk.join(' and ')} is now at risk; I am alerting the owner.` : ''}`
      : `Noted the ${severity} issue on ${machine_id}.`;
    res.json({ ok: true, say, machine_id, machine_down: machineDown, affected_orders: affected.map((a) => ({ order_id: a.id, status: a.risk.status })) });
  });

  const orderStatus = (args: Record<string, unknown>) => {
    const parsed = OrderId.safeParse(args.order_id);
    if (!parsed.success) return null;
    const o = db().q.order.get(parsed.data)!;
    const m = db().q.machine.get(o.machine_id);
    return {
      ok: true,
      say: `Order ${o.id}: ${o.qty_done} of ${o.qty_total} done on ${o.machine_id}${m?.status === 'down' ? ', which is down' : ''}. ${forecastWords(o.status, o.risk_reason, o.forecast_at)}.`,
      order_id: o.id,
      qty_done: o.qty_done,
      qty_total: o.qty_total,
      status: o.status,
      forecast_at: o.forecast_at,
      due_at: o.due_at,
    };
  };
  r.get('/order-status/:order_id', sup, (req, res) => {
    const out = orderStatus(toolArgs(req));
    if (!out) return res.status(422).json({ ok: false, say: 'I don\'t know that order number.', field: 'order_id' });
    res.json(out);
  });
  // Fallback if the agent sends the id as a query/body field instead of in the path.
  r.all('/order-status', sup, (req, res) => {
    const out = orderStatus(toolArgs(req));
    if (!out) return res.status(422).json({ ok: false, say: 'I don\'t know that order number.', field: 'order_id' });
    res.json(out);
  });

  r.get('/my-next-task', sup, (_req, res) => {
    const call = res.locals.call as CallRow;
    const out = nextTask(call.person_id);
    log.info('tool_next_task', { callId: call.id });
    res.json(out);
  });

  r.use(ownerToolsRouter());
  return r;
}
