/**
 * Demo factory: Sharada Precision Works, Baikampady, Mangaluru (numbers from the Stitch designs).
 * State is "before the demo call": order #482 is WATCH on M-02 (running). The supervisor's call
 * ("482, 300 done, machine 2 down") turns it RED. Times are relative to the demo day (DEMO_NOW).
 */
import type { Db } from './db.js';
import { computeRisk } from './risk.js';
import { addWorkingHours, shiftStartOf } from './worktime.js';

export const FACTORY = { name: 'Sharada Precision Works', location: 'Baikampady, Mangaluru', shift: 'Shift A' } as const;

export const MACHINES = [
  { id: 'M-01', name: 'CNC lathe 1' },
  { id: 'M-02', name: 'CNC lathe 2' },
  { id: 'M-03', name: 'VMC 1' },
  { id: 'M-04', name: 'CNC lathe 3' },
  { id: 'M-05', name: 'Turning centre' },
] as const;

export const PEOPLE = [
  { id: 'p-ravi', name: 'Ravi', role: 'supervisor' },
  { id: 'p-suresh', name: 'Suresh', role: 'supervisor' },
  { id: 'p-mahesh', name: 'Mahesh', role: 'supervisor' },
  { id: 'p-deepak', name: 'Deepak', role: 'supervisor' },
  { id: 'p-kiran', name: 'Kiran', role: 'supervisor' },
  { id: 'p-prakash', name: 'Prakash Shetty', role: 'owner' },
] as const;

/** dueDays: 0 = today 17:00, 1 = next working day 17:00, ... */
export const ORDERS = [
  { id: '482', buyer: 'Konkan Auto Components', part: 'Steel flange 80mm', qty_total: 800, start: 0, machine: 'M-02', sup: 'p-ravi', dueDays: 1 },
  { id: '477', buyer: 'Westcoast Pumps', part: 'Pump housing', qty_total: 300, start: 150, machine: 'M-01', sup: 'p-suresh', dueDays: 1 },
  { id: '485', buyer: 'Udupi Agro Machinery', part: 'Shaft 40mm', qty_total: 600, start: 258, machine: 'M-03', sup: 'p-mahesh', dueDays: 2 },
  { id: '469', buyer: 'Karavali Fabricators', part: 'Bracket L-type', qty_total: 800, start: 485, machine: 'M-04', sup: 'p-deepak', dueDays: 1 },
  { id: '490', buyer: 'Konkan Auto Components', part: 'Bush 25mm', qty_total: 900, start: 350, machine: 'M-05', sup: 'p-kiran', dueDays: 2 },
  { id: '471', buyer: 'Westcoast Pumps', part: 'Bush 25mm', qty_total: 400, start: 255, machine: 'M-01', sup: 'p-suresh', dueDays: 0 },
] as const;

type SeedLog = { order: string; at: string; qty: number; by: string; source: 'voice' | 'manual'; lang?: string; note?: string };
const LOGS: SeedLog[] = [
  { order: '482', at: '10:15', qty: 180, by: 'p-ravi', source: 'voice', lang: 'KN' },
  { order: '471', at: '10:30', qty: 320, by: 'p-suresh', source: 'voice', lang: 'EN' },
  { order: '469', at: '10:45', qty: 600, by: 'p-deepak', source: 'voice', lang: 'KN' },
  { order: '477', at: '11:00', qty: 180, by: 'p-suresh', source: 'voice', lang: 'EN' },
  { order: '485', at: '11:15', qty: 380, by: 'p-mahesh', source: 'manual' },
  { order: '471', at: '12:10', qty: 380, by: 'p-suresh', source: 'voice', lang: 'EN', note: '471 at 380, last 20 after lunch' },
  { order: '482', at: '12:40', qty: 250, by: 'p-ravi', source: 'voice', lang: 'KN+EN', note: '482 eradu nooru aivattu aaytu' },
  { order: '490', at: '12:45', qty: 540, by: 'p-kiran', source: 'voice', lang: 'EN', note: '490 bush, 540 done' },
  { order: '469', at: '13:20', qty: 720, by: 'p-deepak', source: 'voice', lang: 'KN', note: '469 bracket 720 mugitu, almost ready' },
  { order: '485', at: '13:50', qty: 480, by: 'p-mahesh', source: 'voice', lang: 'HI', note: '485 ka 480 piece ho gaya, M-03 smooth' },
  { order: '477', at: '14:12', qty: 210, by: 'p-suresh', source: 'voice', lang: 'EN', note: 'Order 477 at 210, coolant pressure slightly low' },
];

export const ORDER_IDS = ORDERS.map((o) => o.id) as unknown as readonly [string, ...string[]];
export const MACHINE_IDS = MACHINES.map((m) => m.id) as unknown as readonly [string, ...string[]];

/** Wipe and re-seed the demo factory as of `now`. */
export function seedDemo({ raw, q }: Db, now: Date): void {
  const shiftStart = shiftStartOf(now);
  const atToday = (hhmm: string) => {
    const [h, m] = hhmm.split(':').map(Number) as [number, number];
    return new Date(shiftStart.getTime() + ((h - 8) * 60 + m) * 60_000);
  };
  raw.transaction(() => {
    raw.exec('DELETE FROM transcripts; DELETE FROM calls; DELETE FROM alerts; DELETE FROM issues; DELETE FROM progress_logs; DELETE FROM orders; DELETE FROM people; DELETE FROM machines;');
    const insM = raw.prepare("INSERT INTO machines(id, name, status) VALUES (?, ?, 'running')");
    for (const m of MACHINES) insM.run(m.id, m.name);
    const insP = raw.prepare('INSERT INTO people(id, name, role) VALUES (?, ?, ?)');
    for (const p of PEOPLE) insP.run(p.id, p.name, p.role);
    const insO = raw.prepare(
      'INSERT INTO orders(id, buyer, part, qty_total, qty_done, qty_at_shift_start, machine_id, supervisor_id, due_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
    for (const o of ORDERS) {
      const due = addWorkingHours(shiftStart, 9 * (o.dueDays + 1));
      insO.run(o.id, o.buyer, o.part, o.qty_total, o.start, o.start, o.machine, o.sup, due.toISOString());
    }
    const lastAt = new Map<string, Date>();
    const prevQty = new Map<string, number>(ORDERS.map((o) => [o.id, o.start]));
    for (const l of LOGS) {
      const at = atToday(l.at);
      const prev = prevQty.get(l.order)!;
      q.insertLog.run({ order_id: l.order, qty_done_total: l.qty, delta: l.qty - prev, reported_by: l.by, at: at.toISOString(), source: l.source, note: l.note ?? null, lang: l.lang ?? null, call_id: null });
      q.setQty.run(l.qty, l.order);
      prevQty.set(l.order, l.qty);
      lastAt.set(l.order, at);
    }
    // Risk "as of" each order's last update (event-driven evaluation, like the live system).
    for (const o of ORDERS) {
      const row = q.order.get(o.id)!;
      const asOf = lastAt.get(o.id) ?? now;
      const r = computeRisk({ order: row, machineDown: false, now: asOf });
      q.setRisk.run({ id: o.id, status: r.status, forecast_at: r.forecastAt, risk_reason: r.reason, actual_rate: r.actualRate, needed_rate: r.neededRate, risk_at: asOf.toISOString() });
    }
  })();
}
