import { computeOptions, holdForecast, type Action } from './options.js';
import { explainRiskTemplate } from './reasoning.js';
import { istDate } from './worktime.js';
import { STATUS_WORDS, sayDateTime } from './format.js';
/** Domain operations shared by voice tools and tests. All synchronous SQLite: fast enough for < 500 ms tools. */
import { db, type OrderRow } from './db.js';
import { now } from './clock.js';
import { computeRisk, STATUS_RANK, type RiskResult } from './risk.js';
import { publish } from './events.js';
import { buildState } from './state.js';

/** Extension points wired in by alerts.ts (LLM reasoning runs async, never inside a tool request). */
export const hooks = {
  onWorsened: (_orderId: string): void => {},
  onCallEnded: (_callId: string): void => {},
};

export function riskFor(o: OrderRow, at = now()): RiskResult {
  const m = db().q.machine.get(o.machine_id);
  return computeRisk({ order: o, machineDown: m?.status === 'down', now: at });
}

export function recomputeOrder(orderId: string, at = now()) {
  const { q } = db();
  const before = q.order.get(orderId);
  if (!before) throw new Error('unknown order');
  const r = riskFor(before, at);
  q.setRisk.run({ id: orderId, status: r.status, forecast_at: r.forecastAt, risk_reason: r.reason, actual_rate: r.actualRate, needed_rate: r.neededRate, risk_at: at.toISOString() });
  const worsened = STATUS_RANK[r.status] > STATUS_RANK[before.status];
  return { before, risk: r, worsened };
}

export function publishState(): void {
  publish('state', buildState());
}

function afterChange(worsenedIds: string[]): void {
  publishState();
  for (const id of worsenedIds) setImmediate(() => hooks.onWorsened(id));
}

export function logProgress(input: { orderId: string; qty: number; personId: string; callId: string | null; note: string | null; lang?: string | null }) {
  const { q, raw } = db();
  const at = now();
  const result = raw.transaction(() => {
    const o = q.order.get(input.orderId)!;
    q.insertLog.run({ order_id: o.id, qty_done_total: input.qty, delta: input.qty - o.qty_done, reported_by: input.personId, at: at.toISOString(), source: input.callId ? 'voice' : 'manual', note: input.note, lang: input.lang ?? null, call_id: input.callId });
    q.setQty.run(input.qty, o.id);
    return recomputeOrder(o.id, at);
  })();
  afterChange(result.worsened ? [input.orderId] : []);
  return result;
}

const DOWN_WORDS = /\b(down|stop|stopped|broke|broken|break|breakdown|seiz|jam|not working|band|kharab|nilli|nintide|off)\b/i;

export function reportIssue(input: { machineId: string; description: string; severity: 'low' | 'medium' | 'high'; orderId: string | null; personId: string; callId: string | null }) {
  const { q, raw } = db();
  const at = now();
  const machineDown = input.severity === 'high' || DOWN_WORDS.test(input.description);
  const results = raw.transaction(() => {
    q.insertIssue.run({ machine_id: input.machineId, order_id: input.orderId, description: input.description, severity: input.severity, at: at.toISOString(), reported_by: input.personId, call_id: input.callId });
    if (machineDown) q.setMachineDown.run(input.description, at.toISOString(), input.machineId);
    return q.ordersOnMachine.all(input.machineId).map((o) => ({ id: o.id, ...recomputeOrder(o.id, at) }));
  })();
  afterChange(results.filter((r) => r.worsened).map((r) => r.id));
  return { machineDown, affected: results };
}

// ---------------------------------------------------------------- owner + planning operations
const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);

export type OpResult = { ok: true; say: string; [k: string]: unknown } | { ok: false; status: number; say: string };

/** Applies an approved recovery plan, records the decision on the alert, recomputes the forecast. */
export function approveAction(orderId: string, action: Action, callId: string | null): OpResult {
  const { q, raw } = db();
  const t = now();
  const order = q.order.get(orderId)!;
  const open = q.latestOpenAlertForOrder.get(orderId);
  if (!open && order.rate_override !== null) {
    return { ok: false, status: 409, say: `A plan is already approved for order ${orderId}.` };
  }
  const machines = q.machines.all();
  const options = computeOptions(order, machines, q.orders.all(), t);
  const opt = options.find((o) => o.action === action);
  if (!opt) return { ok: false, status: 422, say: `${action.replace('_', ' ')} is not possible right now. Try another option.` };

  const result = raw.transaction(() => {
    let alertId = open?.id;
    if (!alertId) {
      const risk = riskFor(order, t);
      const tpl = explainRiskTemplate({ order, risk, issues: q.issues.all(), machines, options, projectedAt: risk.forecastAt });
      alertId = Number(q.insertAlert.run({
        order_id: orderId, level: risk.status, headline: tpl.headline, cause: tpl.cause, recommendation: tpl.recommendation.detail,
        recommended_action: tpl.recommendation.action, options_json: JSON.stringify(options), spoken_brief: tpl.spoken_brief, source: 'template', created_at: t.toISOString(),
      }).lastInsertRowid);
    }
    if (action !== 'notify_buyer') {
      q.setPlan.run({ id: orderId, machine_id: opt.machine_id, rate_override: opt.rate_override, overtime_hours: opt.overtime_hours, overtime_date: opt.overtime_hours ? istDate(t) : null });
    }
    q.decideAlert.run(action, t.toISOString(), callId, alertId);
    return { alertId, ...recomputeOrder(orderId, t) };
  })();
  publishState();
  publish('decision', { order_id: orderId, action, label: opt.label, alert_id: result.alertId, forecast_at: result.risk.forecastAt, status: result.risk.status, cost_inr: opt.cost_inr });
  const when = result.risk.forecastAt ?? opt.forecast_at;
  const late = result.risk.status === 'red' || (when !== null && when > order.due_at);
  return {
    ok: true,
    say: `Approved: ${opt.label}. New forecast ${when ? sayDateTime(when) : 'not available'}, ${late ? 'still late' : 'on time'}.`,
    order_id: orderId, action, label: opt.label, forecast_at: when, status: result.risk.status, cost_inr: opt.cost_inr,
  };
}

/** Most urgent task for a supervisor (deterministic). */
export function nextTask(personId: string): OpResult {
  const { q } = db();
  const all = q.orders.all().filter((o) => o.qty_done < o.qty_total); // sorted red, amber, green, then due
  const mine = all.filter((o) => o.supervisor_id === personId);
  const o = (mine.length ? mine : all)[0];
  if (!o) return { ok: true, say: 'All orders are complete. Nothing pending.' };
  const m = q.machine.get(o.machine_id);
  const remaining = o.qty_total - o.qty_done;
  const decided = q.alerts.all().find((a) => a.order_id === o.id && a.decision);
  let say: string;
  if (decided && o.rate_override !== null) {
    say = `Order ${o.id}: run it on ${o.machine_id}${o.overtime_hours ? ` with ${o.overtime_hours} hours overtime today` : ''}, as approved. ${remaining} pieces left.`;
  } else if (m?.status === 'down') {
    say = `Order ${o.id}: ${o.machine_id} is down. Get maintenance on it and update me. ${remaining} pieces left.`;
  } else {
    say = `Order ${o.id} on ${o.machine_id}: ${remaining} pieces left, ${STATUS_WORDS[o.status]}${o.needed_rate ? `, need ${Math.round(o.needed_rate)} per hour` : ''}.`;
  }
  return { ok: true, say, order_id: o.id, machine_id: o.machine_id, remaining, status: o.status };
}

export function createOrder(input: { id: string; buyer: string; part: string; qty_total: number; due_at: string; machine_id: string }): OpResult {
  const { q } = db();
  const onMachine = q.ordersOnMachine.all(input.machine_id);
  const rates = onMachine.map((o) => o.actual_rate).filter((r) => r > 0);
  const plannedRate = rates.length ? rates.reduce((a, b) => a + b, 0) / rates.length : 40;
  const supervisor = onMachine[0]?.supervisor_id ?? 'p-ravi';
  q.insertOrder.run({ ...input, supervisor_id: supervisor, rate_override: plannedRate });
  const { risk } = recomputeOrder(input.id);
  publishState();
  const m = q.machine.get(input.machine_id);
  const fc = risk.forecastAt ?? holdForecast(q.order.get(input.id)!, m?.status === 'down', now());
  return {
    ok: true,
    say: `Created order ${input.id}: ${input.qty_total} ${input.part} for ${input.buyer}, due ${sayDateTime(input.due_at)} on ${input.machine_id}. ${cap(STATUS_WORDS[risk.status])}${fc ? `, forecast ${sayDateTime(fc)}` : ''}.`,
    order_id: input.id, status: risk.status, forecast_at: fc,
  };
}
