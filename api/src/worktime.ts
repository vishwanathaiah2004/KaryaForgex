/**
 * Working-time arithmetic for the factory: IST (UTC+05:30, no DST), shift 08:00-17:00, Mon-Sat.
 * Pure functions; no clock access.
 */
export const IST_OFFSET_MS = 330 * 60_000;
export const SHIFT_START_HOUR = 8;
export const SHIFT_HOURS = 9;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export interface Overtime {
  /** IST calendar date YYYY-MM-DD on which the shift is extended. */
  date: string;
  hours: number;
}

/** Parse an IST wall-clock time like '2026-12-05T14:32'. */
export function ist(local: string): Date {
  return new Date(`${local}${local.length === 16 ? ':00' : ''}+05:30`);
}

/** IST calendar date (YYYY-MM-DD) of an instant. */
export function istDate(d: Date): string {
  return new Date(d.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** UTC ms of IST midnight for the IST day containing `ms`. */
function istMidnight(ms: number): number {
  const local = ms + IST_OFFSET_MS;
  return local - (((local % DAY) + DAY) % DAY) - IST_OFFSET_MS;
}

function isWorkingDay(midnightMs: number): boolean {
  const dow = new Date(midnightMs + IST_OFFSET_MS).getUTCDay();
  return dow >= 1 && dow <= 6; // Mon-Sat
}

function windowFor(midnightMs: number, ot?: Overtime | null): [number, number] | null {
  if (!isWorkingDay(midnightMs)) return null;
  const start = midnightMs + SHIFT_START_HOUR * HOUR;
  let hours = SHIFT_HOURS;
  if (ot && ot.hours > 0 && istDate(new Date(midnightMs)) === ot.date) hours += ot.hours;
  return [start, start + hours * HOUR];
}

/** Working hours between a and b (negative if b < a). */
export function workingHoursBetween(a: Date, b: Date, ot?: Overtime | null): number {
  const am = a.getTime();
  const bm = b.getTime();
  if (bm < am) return -workingHoursBetween(b, a, ot);
  let total = 0;
  for (let day = istMidnight(am); day < bm; day += DAY) {
    const w = windowFor(day, ot);
    if (!w) continue;
    const s = Math.max(am, w[0]);
    const e = Math.min(bm, w[1]);
    if (e > s) total += e - s;
  }
  return total / HOUR;
}

/** Add (or, if negative, subtract) working hours. Result rounded to the second. */
export function addWorkingHours(start: Date, hours: number, ot?: Overtime | null): Date {
  if (!Number.isFinite(hours)) throw new RangeError('hours must be finite');
  let remaining = Math.abs(hours) * HOUR;
  const startMs = start.getTime();
  if (remaining === 0) return new Date(startMs);
  const round = (ms: number) => new Date(Math.round(ms / 1000) * 1000);
  if (hours > 0) {
    for (let day = istMidnight(startMs), i = 0; i < 2000; day += DAY, i++) {
      const w = windowFor(day, ot);
      if (!w) continue;
      const s = Math.max(startMs, w[0]);
      if (s >= w[1]) continue;
      const avail = w[1] - s;
      if (remaining <= avail) return round(s + remaining);
      remaining -= avail;
    }
  } else {
    for (let day = istMidnight(startMs), i = 0; i < 2000; day -= DAY, i++) {
      const w = windowFor(day, ot);
      if (!w) continue;
      const e = Math.min(startMs, w[1]);
      if (e <= w[0]) continue;
      const avail = e - w[0];
      if (remaining <= avail) return round(e - remaining);
      remaining -= avail;
    }
  }
  throw new RangeError('working-hours horizon exceeded');
}

/** 08:00 IST on the IST day of `now`. */
export function shiftStartOf(now: Date): Date {
  return new Date(istMidnight(now.getTime()) + SHIFT_START_HOUR * HOUR);
}

/** Working hours since today's shift start, minimum 0.25 (PRD section 8). */
export function hoursElapsedInShift(now: Date, ot?: Overtime | null): number {
  return Math.max(0.25, workingHoursBetween(shiftStartOf(now), now, ot));
}
