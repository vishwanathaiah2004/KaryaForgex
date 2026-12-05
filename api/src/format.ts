/** Human/speech formatting in IST. */
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function parts(iso: string | Date) {
  const d = new Date(new Date(iso).getTime() + 330 * 60_000);
  return { dow: d.getUTCDay(), day: d.getUTCDate(), mon: d.getUTCMonth(), h: d.getUTCHours(), m: d.getUTCMinutes() };
}
const pad = (n: number) => String(n).padStart(2, '0');

/** "Fri 6 Dec, 16:25" */
export function fmtDateTime(iso: string | Date): string {
  const p = parts(iso);
  return `${DAYS[p.dow]} ${p.day} ${MONTHS[p.mon]}, ${pad(p.h)}:${pad(p.m)}`;
}
/** "14:32" */
export function fmtTime(iso: string | Date): string {
  const p = parts(iso);
  return `${pad(p.h)}:${pad(p.m)}`;
}
/** Speakable: "Friday 4:25 PM" */
export function sayDateTime(iso: string | Date): string {
  const p = parts(iso);
  const h12 = p.h % 12 === 0 ? 12 : p.h % 12;
  return `${DAYS_LONG[p.dow]} ${h12}${p.m ? `:${pad(p.m)}` : ''} ${p.h < 12 ? 'AM' : 'PM'}`;
}
export const STATUS_WORDS = { green: 'on track', amber: 'on watch', red: 'at risk' } as const;
export const STATUS_LABEL = { green: 'ON TRACK', amber: 'WATCH', red: 'AT RISK' } as const;
