/** IST formatting (the factory runs on IST regardless of the viewer's timezone). */
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n: number) => String(n).padStart(2, '0');

export function ist(iso: string) {
  const d = new Date(new Date(iso).getTime() + 330 * 60_000);
  return { dow: d.getUTCDay(), day: d.getUTCDate(), mon: d.getUTCMonth(), h: d.getUTCHours(), m: d.getUTCMinutes(), date: d.toISOString().slice(0, 10) };
}
/** 14:32 */
export const time = (iso: string) => { const p = ist(iso); return `${pad(p.h)}:${pad(p.m)}`; };
/** Mon 7 Dec */
export const day = (iso: string) => { const p = ist(iso); return `${DAYS[p.dow]} ${p.day} ${MONTHS[p.mon]}`; };
/** Mon 7 Dec, 17:00 */
export const dateTime = (iso: string) => `${day(iso)}, ${time(iso)}`;
/** Sat 5 Dec · 14:32 */
export const headerNow = (iso: string) => `${day(iso)} · ${time(iso)}`;
/** Same day as `now` → "Sat 15:15"; otherwise "Mon 7 Dec". */
export function shortWhen(iso: string, nowIso: string, withTime = false) {
  const p = ist(iso);
  if (p.date === ist(nowIso).date || withTime) return `${DAYS[p.dow]} ${time(iso)}`;
  return day(iso);
}
export const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;
export const hoursMinutes = (h: number) => `${Math.floor(h)}h ${pad(Math.round((h % 1) * 60))}m`;
