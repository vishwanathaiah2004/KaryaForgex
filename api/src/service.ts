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

export function logProgress(input: { orderId: string; qty: number; personId: string; callId: string | null; note: string | null }) {
  const { q, raw } = db();
  const at = now();
  const result = raw.transaction(() => {
    const o = q.order.get(input.orderId)!;
    q.insertLog.run({ order_id: o.id, qty_done_total: input.qty, delta: input.qty - o.qty_done, reported_by: input.personId, at: at.toISOString(), source: input.callId ? 'voice' : 'manual', note: input.note, lang: null, call_id: input.callId });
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
