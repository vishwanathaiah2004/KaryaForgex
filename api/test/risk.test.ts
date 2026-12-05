import { describe, it, expect } from 'vitest';
import { computeRisk, validateQty, type RiskOrder } from '../src/risk.js';
import { addWorkingHours, workingHoursBetween, shiftStartOf, hoursElapsedInShift, ist } from '../src/worktime.js';
import { now } from '../src/clock.js';

// Sat 5 Dec 2026, 14:32 IST (demo "now"); due Mon 7 Dec 17:00
const NOW = new Date('2026-12-05T14:32:00+05:30');
const DUE_17 = '2026-12-07T17:00:00+05:30';

function order(p: Partial<RiskOrder> = {}): RiskOrder {
  return { qty_total: 800, qty_done: 300, qty_at_shift_start: 0, due_at: DUE_17, rate_override: null, overtime_hours: 0, overtime_date: null, ...p };
}

describe('working-hours maths (shift 08:00-17:00 IST, Mon-Sat)', () => {
  it('counts hours inside one shift', () => {
    expect(workingHoursBetween(ist('2026-12-05T08:00'), ist('2026-12-05T14:32'))).toBeCloseTo(6 + 32 / 60, 6);
  });
  it('skips nights', () => {
    expect(workingHoursBetween(NOW, new Date(DUE_17))).toBeCloseTo(2 + 28 / 60 + 9, 6);
  });
  it('skips Sunday', () => {
    // Sat 5 Dec 16:00 -> Mon 7 Dec 09:00 = 1h Sat + 1h Mon
    expect(workingHoursBetween(ist('2026-12-05T16:00'), ist('2026-12-07T09:00'))).toBeCloseTo(2, 6);
  });
  it('is negative when b < a', () => {
    expect(workingHoursBetween(ist('2026-12-05T12:00'), ist('2026-12-05T10:00'))).toBeCloseTo(-2, 6);
  });
  it('addWorkingHours rolls past 17:00 into the next working day', () => {
    expect(addWorkingHours(NOW, 3).toISOString()).toBe(ist('2026-12-07T08:32').toISOString());
  });
  it('addWorkingHours rolls Saturday evening to Monday', () => {
    expect(addWorkingHours(ist('2026-12-05T16:00'), 2).toISOString()).toBe(ist('2026-12-07T09:00').toISOString());
  });
  it('addWorkingHours from before the shift starts at 08:00', () => {
    expect(addWorkingHours(ist('2026-12-05T06:00'), 1).toISOString()).toBe(ist('2026-12-05T09:00').toISOString());
  });
  it('negative hours walk backwards (due - 4 working hours)', () => {
    expect(addWorkingHours(new Date(DUE_17), -4).toISOString()).toBe(ist('2026-12-07T13:00').toISOString());
    expect(addWorkingHours(ist('2026-12-07T09:00'), -2).toISOString()).toBe(ist('2026-12-05T16:00').toISOString());
  });
  it('overtime extends the window on that date only', () => {
    const ot = { date: '2026-12-05', hours: 2 };
    expect(addWorkingHours(NOW, 3, ot).toISOString()).toBe(ist('2026-12-05T17:32').toISOString());
    expect(workingHoursBetween(NOW, ist('2026-12-07T08:00'), ot)).toBeCloseTo(4 + 28 / 60, 6);
  });
  it('hours elapsed has a 0.25h floor', () => {
    expect(hoursElapsedInShift(ist('2026-12-05T08:05'))).toBe(0.25);
    expect(hoursElapsedInShift(ist('2026-12-06T11:00'))).toBe(0.25); // Sunday
    expect(shiftStartOf(NOW).toISOString()).toBe(ist('2026-12-05T08:00').toISOString());
  });
});

describe('computeRisk (PRD section 8)', () => {
  it('green: comfortably ahead of due', () => {
    const r = computeRisk({ order: order({ qty_total: 800, qty_done: 720, qty_at_shift_start: 485 }), machineDown: false, now: NOW });
    expect(r.status).toBe('green');
    expect(r.reason).toBe('on track');
    expect(r.actualRate).toBeCloseTo(235 / (6 + 32 / 60), 6);
    expect(r.forecastAt).not.toBeNull();
  });

  it('amber: forecast inside the 4 working-hour buffer', () => {
    // 300 in 6.533h = 45.9/h; 500 left -> 10.89h -> Mon 16:25, after Mon 13:00 but before Mon 17:00
    const r = computeRisk({ order: order(), machineDown: false, now: NOW });
    expect(r.status).toBe('amber');
    expect(r.reason).toBe('inside buffer');
    expect(new Date(r.forecastAt!).getTime()).toBeLessThanOrEqual(new Date(DUE_17).getTime());
  });

  it('red by date: forecast after due', () => {
    const r = computeRisk({ order: order({ qty_at_shift_start: 182 }), machineDown: false, now: NOW });
    expect(r.status).toBe('red');
    expect(r.reason).toBe('forecast after due date');
    expect(new Date(r.forecastAt!).getTime()).toBeGreaterThan(new Date(DUE_17).getTime());
    expect(r.actualRate).toBeCloseTo(18.06, 1);
  });

  it('red by machine down: no forecast', () => {
    const r = computeRisk({ order: order(), machineDown: true, now: NOW });
    expect(r.status).toBe('red');
    expect(r.reason).toBe('machine down');
    expect(r.forecastAt).toBeNull();
    expect(r.effectiveRate).toBe(0);
  });

  it('red when nothing produced this shift (rate 0)', () => {
    const r = computeRisk({ order: order({ qty_done: 300, qty_at_shift_start: 300 }), machineDown: false, now: NOW });
    expect(r.status).toBe('red');
    expect(r.forecastAt).toBeNull();
  });

  it('complete: green with forecast = now even if machine is down', () => {
    const r = computeRisk({ order: order({ qty_done: 800 }), machineDown: true, now: NOW });
    expect(r.status).toBe('green');
    expect(r.reason).toBe('complete');
    expect(r.forecastAt).toBe(NOW.toISOString());
    expect(r.remaining).toBe(0);
  });

  it('needed rate = remaining / working hours until due', () => {
    const r = computeRisk({ order: order(), machineDown: false, now: NOW });
    expect(r.neededRate).toBeCloseTo(500 / (11 + 28 / 60), 6);
  });

  it('approved plan: rate override + overtime recovers the order', () => {
    // move to M-04 at 40/h + 2h overtime today: 500/40 = 12.5h -> Sat 4.47h + Mon 8.03h -> Mon 16:02
    const r = computeRisk({
      order: order({ qty_at_shift_start: 182, rate_override: 40, overtime_hours: 2, overtime_date: '2026-12-05' }),
      machineDown: false,
      now: NOW,
    });
    expect(r.effectiveRate).toBe(40);
    expect(r.status).toBe('amber');
    expect(r.forecastAt).toBe(ist('2026-12-07T16:02').toISOString());
  });
});

describe('validateQty', () => {
  const o = order({ qty_done: 250 });
  it('accepts values between qty_done and qty_total', () => {
    expect(validateQty(o, 250).ok).toBe(true);
    expect(validateQty(o, 800).ok).toBe(true);
  });
  it('rejects going backwards with a speakable message', () => {
    const v = validateQty(o, 200);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.say).toMatch(/lower than the 250 already logged/);
  });
  it('rejects overshoot', () => {
    const v = validateQty(o, 900);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.say).toMatch(/only 800/);
  });
  it('rejects non-integers', () => {
    expect(validateQty(o, 300.5).ok).toBe(false);
  });
});

describe('DEMO_NOW', () => {
  it('freezes the clock at DEMO_NOW', () => {
    expect(now().toISOString()).toBe(NOW.toISOString());
  });
});
