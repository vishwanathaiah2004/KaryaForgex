/**
 * Risk engine (PRD section 8). Pure and deterministic: no clock, no DB, no LLM.
 */
import { addWorkingHours, hoursElapsedInShift, workingHoursBetween, type Overtime } from './worktime.js';

export type RiskStatus = 'green' | 'amber' | 'red';
export type RiskReason = 'complete' | 'machine down' | 'forecast after due date' | 'inside buffer' | 'on track';

export interface RiskOrder {
  qty_total: number;
  qty_done: number;
  qty_at_shift_start: number;
  due_at: string;
  /** Pieces/hour from an approved recovery plan (replaces the measured rate). */
  rate_override: number | null;
  overtime_hours: number;
  overtime_date: string | null;
}

export interface RiskInput {
  order: RiskOrder;
  machineDown: boolean;
  now: Date;
}

export interface RiskResult {
  status: RiskStatus;
  reason: RiskReason;
  forecastAt: string | null;
  actualRate: number;
  effectiveRate: number;
  /** Pieces/hour needed from now to finish by due; null if due has passed. */
  neededRate: number | null;
  remaining: number;
  hoursElapsed: number;
}

export const BUFFER_WORKING_HOURS = 4;
export const STATUS_RANK: Record<RiskStatus, number> = { green: 0, amber: 1, red: 2 };

export function overtimeOf(o: Pick<RiskOrder, 'overtime_hours' | 'overtime_date'>): Overtime | null {
  return o.overtime_date && o.overtime_hours > 0 ? { date: o.overtime_date, hours: o.overtime_hours } : null;
}

const roundToMinute = (d: Date) => new Date(Math.round(d.getTime() / 60_000) * 60_000);

export function computeRisk({ order, machineDown, now }: RiskInput): RiskResult {
  const ot = overtimeOf(order);
  const hoursElapsed = hoursElapsedInShift(now);
  const actualRate = Math.max(0, (order.qty_done - order.qty_at_shift_start) / hoursElapsed);
  const effectiveRate = machineDown ? 0 : (order.rate_override ?? actualRate);
  const remaining = Math.max(0, order.qty_total - order.qty_done);
  const due = new Date(order.due_at);
  const hoursToDue = workingHoursBetween(now, due, ot);
  const neededRate = remaining === 0 ? 0 : hoursToDue > 0 ? remaining / hoursToDue : null;

  const base = { actualRate, effectiveRate, neededRate, remaining, hoursElapsed };
  if (remaining === 0) return { ...base, status: 'green', reason: 'complete', forecastAt: now.toISOString() };
  if (effectiveRate <= 0) return { ...base, status: 'red', reason: 'machine down', forecastAt: null };

  const forecast = roundToMinute(addWorkingHours(now, remaining / effectiveRate, ot));
  const forecastAt = forecast.toISOString();
  if (forecast > due) return { ...base, status: 'red', reason: 'forecast after due date', forecastAt };
  const bufferStart = addWorkingHours(due, -BUFFER_WORKING_HOURS);
  if (forecast > bufferStart) return { ...base, status: 'amber', reason: 'inside buffer', forecastAt };
  return { ...base, status: 'green', reason: 'on track', forecastAt };
}

export type QtyCheck = { ok: true } | { ok: false; say: string };

/** qty_done_total must be an integer between qty_done and qty_total (PRD section 8). */
export function validateQty(order: Pick<RiskOrder, 'qty_done' | 'qty_total'>, qtyDoneTotal: number): QtyCheck {
  if (!Number.isInteger(qtyDoneTotal)) return { ok: false, say: 'Please give a whole number of pieces.' };
  if (qtyDoneTotal < order.qty_done) {
    return { ok: false, say: `That is lower than the ${order.qty_done} already logged. What is the total done so far?` };
  }
  if (qtyDoneTotal > order.qty_total) {
    return { ok: false, say: `This order has only ${order.qty_total} pieces. Please check the total done.` };
  }
  return { ok: true };
}
