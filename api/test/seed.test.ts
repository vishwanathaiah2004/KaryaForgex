import { describe, it, expect, beforeEach } from 'vitest';
import { openDb, type Db } from '../src/db.js';
import { seedDemo, ORDER_IDS, MACHINE_IDS } from '../src/seed.js';
import { computeRisk } from '../src/risk.js';
import { now } from '../src/clock.js';

let d: Db;
beforeEach(() => {
  d = openDb(':memory:');
  seedDemo(d, now());
});

describe('seed (matches the Stitch designs)', () => {
  it('has 6 orders, 5 machines, supervisors and the owner', () => {
    expect([...ORDER_IDS].sort()).toEqual(['469', '471', '477', '482', '485', '490']);
    expect(MACHINE_IDS).toEqual(['M-01', 'M-02', 'M-03', 'M-04', 'M-05']);
    expect(d.q.machines.all().every((m) => m.status === 'running')).toBe(true);
    const people = d.q.people.all();
    expect(people.find((p) => p.role === 'owner')?.name).toBe('Prakash Shetty');
    expect(people.filter((p) => p.role === 'supervisor').map((p) => p.name)).toContain('Ravi');
  });

  it('order #482 is the steel flange for Konkan Auto on M-02, due Fri 6 Dec 17:00 IST', () => {
    const o = d.q.order.get('482')!;
    expect(o).toMatchObject({ part: 'Steel flange 80mm', buyer: 'Konkan Auto Components', machine_id: 'M-02', qty_total: 800, qty_done: 250 });
    expect(o.due_at).toBe(new Date('2024-12-06T17:00:00+05:30').toISOString());
  });

  it('pre-call statuses: #482 and #477 WATCH, rest ON TRACK', () => {
    const s = Object.fromEntries(d.q.orders.all().map((o) => [o.id, o.status]));
    expect(s).toEqual({ '482': 'amber', '477': 'amber', '485': 'green', '469': 'green', '490': 'green', '471': 'green' });
  });

  it('the demo update (300 done, M-02 down) makes #482 RED', () => {
    const o = { ...d.q.order.get('482')!, qty_done: 300 };
    expect(computeRisk({ order: o, machineDown: false, now: now() }).status).toBe('amber');
    const r = computeRisk({ order: o, machineDown: true, now: now() });
    expect(r).toMatchObject({ status: 'red', reason: 'machine down', forecastAt: null });
  });

  it('progress logs carry morning history with deltas', () => {
    const logs = d.q.logsForOrder.all('482');
    expect(logs.map((l) => [l.qty_done_total, l.delta])).toEqual([[180, 180], [250, 70]]);
  });

  it('rejects out-of-range rows at the DB level too', () => {
    expect(() => d.raw.prepare("UPDATE orders SET qty_done = 900 WHERE id = '482'").run()).toThrow(/CHECK/);
    expect(() => d.raw.prepare("UPDATE machines SET status = 'idle' WHERE id = 'M-01'").run()).toThrow(/CHECK/);
  });
});
