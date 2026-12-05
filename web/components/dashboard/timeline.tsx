import type { FactoryState, Status } from '@/lib/types';
import { ist } from '@/lib/format';
import { cn } from '@/lib/utils';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const SHORT: Record<string, string> = { flange: 'Flange', housing: 'Housing', shaft: 'Shaft', bracket: 'Bracket', bush: 'Bush' };
const shortPart = (p: string) => Object.entries(SHORT).find(([k]) => p.toLowerCase().includes(k))?.[1] ?? p.split(' ')[0];

/** 7 working-day columns: 3 before today, today, 3 after (Sundays skipped). */
function columns(nowIso: string) {
  const today = new Date(ist(nowIso).date + 'T00:00:00Z');
  const step = (d: Date, n: number) => {
    const x = new Date(d);
    let left = Math.abs(n);
    while (left > 0) {
      x.setUTCDate(x.getUTCDate() + Math.sign(n));
      if (x.getUTCDay() !== 0) left--;
    }
    return x;
  };
  return [-3, -2, -1, 0, 1, 2, 3].map((n) => step(today, n).toISOString().slice(0, 10));
}

export function ForecastTimeline({ state }: { state: FactoryState }) {
  const cols = columns(state.now);
  const todayIdx = 3;
  /** Position in columns (0..7): day index + fraction of the 08:00-17:00 shift. */
  const pos = (iso: string) => {
    const p = ist(iso);
    const idx = cols.indexOf(p.date);
    const frac = Math.min(1, Math.max(0, (p.h + p.m / 60 - 8) / 9));
    if (idx === -1) return p.date < cols[0]! ? 0 : 7;
    return idx + frac;
  };
  const start = todayIdx - 2; // bars start two working days back: production history window
  const pct = (x: number) => `${(Math.max(start, Math.min(7, x)) / 7) * 100}%`;
  const color: Record<Status, string> = { green: 'bg-status-track', amber: 'bg-status-watch', red: 'bg-status-track' };

  return (
    <section className="bg-light-surface-container border border-light-outline rounded-md p-lg flex flex-col gap-md" aria-label="Forecast vs due timeline">
      <div className="flex items-center justify-between">
        <h2 className="text-title-md">Forecast vs due</h2>
        <div className="flex items-center gap-lg text-body-sm text-light-on-surface-muted">
          <span className="inline-flex items-center gap-xs"><span className="w-2.5 h-2.5 rounded-full bg-light-primary inline-block" aria-hidden="true" /> Due date</span>
          <span className="inline-flex items-center gap-xs"><span className="w-3 h-1.5 rounded-sm bg-status-track inline-block" aria-hidden="true" /> On time</span>
          <span className="inline-flex items-center gap-xs"><span className="w-3 h-1.5 rounded-sm bg-status-risk inline-block" aria-hidden="true" /> Overshoot</span>
        </div>
      </div>
      <div className="grid grid-cols-12 items-center border-b border-light-outline pb-xs">
        <span className="col-span-2 text-label-sm text-light-on-surface-muted uppercase">Order</span>
        <div className="col-span-10 grid grid-cols-7 text-center text-label-sm text-light-on-surface-muted tabular-nums">
          {cols.map((c, i) => {
            const d = new Date(c + 'T00:00:00Z');
            return (
              <span key={c} className={cn(i === todayIdx && 'text-light-on-surface')}>
                {DAYS[d.getUTCDay()]} {d.getUTCDate()}
              </span>
            );
          })}
        </div>
      </div>
      <div className="flex flex-col gap-sm">
        {state.orders.map((o) => {
          const fc = o.projected_at;
          const due = pos(o.due_at);
          const end = fc ? pos(fc) : 7;
          const late = fc ? new Date(fc) > new Date(o.due_at) : true;
          return (
            <div key={o.id} className="grid grid-cols-12 items-center">
              <span className="col-span-2 text-label-lg tabular-nums">#{o.id} · {shortPart(o.part)}</span>
              <div className="col-span-10 relative h-6 bg-light-surface rounded-sm" role="img" aria-label={`Order ${o.id}: ${late ? 'forecast after due date' : 'forecast before due date'}`}>
                <div
                  className={cn('absolute top-1/2 -translate-y-1/2 h-2 rounded-l-sm transition-all duration-500', color[o.status], !late && 'rounded-r-sm')}
                  style={{ left: pct(start), width: `calc(${pct(late ? due : end)} - ${pct(start)})` }}
                />
                {late ? (
                  <div className="absolute top-1/2 -translate-y-1/2 h-2 bg-status-risk rounded-r-sm transition-all duration-500" style={{ left: pct(due), width: `calc(${pct(end)} - ${pct(due)})` }} />
                ) : null}
                <span
                  className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3 h-3 rounded-full bg-light-primary border-2 border-light-surface-container"
                  style={{ left: pct(due) }}
                  title={`Due`}
                />
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
