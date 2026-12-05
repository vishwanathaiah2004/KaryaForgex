/**
 * Recovery options for an at-risk order. Deterministic: every forecast comes from the risk engine
 * with a concrete plan applied (machine, rate, overtime). The LLM only picks one and explains it.
 */
import type { MachineRow, OrderRow } from './db.js';
import { computeRisk, type RiskStatus } from './risk.js';
import { addWorkingHours, hoursElapsedInShift, istDate } from './worktime.js';

export type Action = 'overtime' | 'move_machine' | 'split_batch' | 'notify_buyer';
export const ACTIONS: readonly Action[] = ['overtime', 'move_machine', 'split_batch', 'notify_buyer'];

/** Planning assumptions (documented, deterministic). */
export const PLAN = {
  overtimeHours: 2,
  overtimeCostPerHour: 800, // 2 operators x Rs 400/h
  setupHoursMove: 1.5, // fixture + first-off inspection on the new machine
  setupHoursSplit: 2,
  splitRateFactor: 1.2, // two machines shared with their own orders
  moveCost: 600,
  splitCost: 2400,
  repairWorkingHours: 18, // spindle bearing swap incl. parts: about two shifts
  latePenalty: 8500, // SLA penalty risk if shipped late
} as const;

export interface RecoveryOption {
  action: Action;
  label: string;
  detail: string;
  machine_id: string;
  rate_override: number | null;
  overtime_hours: number;
  forecast_at: string | null;
  status: RiskStatus;
  on_time: boolean;
  cost_inr: number;
  cost_note: string;
  recommended: boolean;
}

/** Measured pieces/hour this shift, or the needed rate if nothing measurable yet. */
export function baseRate(o: OrderRow, now: Date): number {
  const measured = (o.qty_done - o.qty_at_shift_start) / hoursElapsedInShift(now);
  return measured > 0 ? measured : Math.max(1, o.needed_rate ?? 1);
}

/** Running machines (other than the order's own) sorted by remaining load in hours. */
export function spareMachines(o: OrderRow, machines: MachineRow[], orders: OrderRow[]): MachineRow[] {
  const load = (mid: string) =>
    orders.filter((x) => x.machine_id === mid && x.id !== o.id).reduce((h, x) => h + (x.qty_total - x.qty_done) / Math.max(1, x.actual_rate), 0);
  return machines.filter((m) => m.id !== o.machine_id && m.status === 'running').sort((a, b) => load(a.id) - load(b.id));
}

/** Forecast if we wait for the current machine (repair assumption when it is down). */
export function holdForecast(o: OrderRow, machineDown: boolean, now: Date): string | null {
  const remaining = o.qty_total - o.qty_done;
  if (remaining <= 0) return now.toISOString();
  const rate = o.rate_override ?? baseRate(o, now);
  const hours = (machineDown ? PLAN.repairWorkingHours : 0) + remaining / rate;
  const d = addWorkingHours(now, hours);
  return new Date(Math.round(d.getTime() / 60_000) * 60_000).toISOString();
}

export function computeOptions(o: OrderRow, machines: MachineRow[], orders: OrderRow[], now: Date): RecoveryOption[] {
  const remaining = o.qty_total - o.qty_done;
  const own = machines.find((m) => m.id === o.machine_id);
  const ownDown = own?.status === 'down';
  const rate = baseRate(o, now);
  const spares = spareMachines(o, machines, orders);
  const best = spares[0];
  const second = spares[1];
  const today = istDate(now);
  const due = new Date(o.due_at);
  const withSetup = (r: number, setup: number) => (remaining > 0 ? remaining / (remaining / r + setup) : r);

  const evalPlan = (rate_override: number, overtime_hours: number) => {
    const r = computeRisk({ order: { ...o, rate_override, overtime_hours, overtime_date: overtime_hours ? today : null }, machineDown: false, now });
    return { forecast_at: r.forecastAt, status: r.status };
  };

  const opts: Omit<RecoveryOption, 'recommended'>[] = [];
  // Overtime: on the own machine if it runs, otherwise on the best spare machine.
  const otMachine = ownDown ? best : own;
  if (otMachine) {
    const r = ownDown ? withSetup(rate, PLAN.setupHoursMove) : rate;
    const e = evalPlan(r, PLAN.overtimeHours);
    opts.push({
      action: 'overtime',
      label: ownDown ? `Move to ${otMachine.id} + ${PLAN.overtimeHours}h overtime` : `${PLAN.overtimeHours}h overtime on ${otMachine.id}`,
      detail: `${ownDown ? `Run on ${otMachine.id} after ${PLAN.setupHoursMove}h setup, ` : ''}extend today's shift by ${PLAN.overtimeHours} hours at ${Math.round(rate)} pcs/hr.`,
      machine_id: otMachine.id, rate_override: r, overtime_hours: PLAN.overtimeHours, ...e,
      on_time: e.status !== 'red', cost_inr: PLAN.overtimeHours * PLAN.overtimeCostPerHour, cost_note: `+${PLAN.overtimeHours}h overtime`,
    });
  }
  if (best) {
    const r = withSetup(rate, PLAN.setupHoursMove);
    const e = evalPlan(r, 0);
    opts.push({
      action: 'move_machine', label: `Move to ${best.id}`, detail: `Shift the batch to ${best.id} (${PLAN.setupHoursMove}h setup), normal hours.`,
      machine_id: best.id, rate_override: r, overtime_hours: 0, ...e, on_time: e.status !== 'red', cost_inr: PLAN.moveCost, cost_note: 'Setup change',
    });
  }
  if (best && second) {
    const r = withSetup(rate * PLAN.splitRateFactor, PLAN.setupHoursSplit);
    const e = evalPlan(r, 0);
    opts.push({
      action: 'split_batch', label: `Split across ${best.id} & ${second.id}`, detail: `Run the remaining ${remaining} pcs on two machines after ${PLAN.setupHoursSplit}h setup.`,
      machine_id: best.id, rate_override: r, overtime_hours: 0, ...e, on_time: e.status !== 'red', cost_inr: PLAN.splitCost, cost_note: 'Setup on 2 machines',
    });
  }
  const hold = holdForecast(o, ownDown, now);
  const holdLate = hold === null || new Date(hold) > due;
  opts.push({
    action: 'notify_buyer',
    label: ownDown ? `Hold on ${o.machine_id} until repair, tell buyer` : 'Keep plan, tell buyer the new date',
    detail: ownDown ? `Wait about ${PLAN.repairWorkingHours} working hours for the ${o.machine_id} repair and share the new date with ${o.buyer}.` : `Share the forecast date with ${o.buyer}.`,
    machine_id: o.machine_id, rate_override: null, overtime_hours: 0, forecast_at: hold, status: holdLate ? 'red' : 'amber',
    on_time: !holdLate, cost_inr: holdLate ? PLAN.latePenalty : 0, cost_note: holdLate ? 'SLA penalty risk' : 'No cost',
  });

  const onTime = opts.filter((x) => x.on_time && x.action !== 'notify_buyer');
  const pick = (onTime.length ? onTime : opts).slice().sort((a, b) =>
    onTime.length ? a.cost_inr - b.cost_inr || cmpDate(a.forecast_at, b.forecast_at) : cmpDate(a.forecast_at, b.forecast_at))[0];
  return opts.map((x) => ({ ...x, recommended: x === pick }));
}

function cmpDate(a: string | null, b: string | null): number {
  return (a ? Date.parse(a) : Infinity) - (b ? Date.parse(b) : Infinity);
}
