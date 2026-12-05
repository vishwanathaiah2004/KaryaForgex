import type { Issue, Log, Order } from '@/lib/types';
import { ist, time } from '@/lib/format';

/** Cumulative output today vs required pace (Stitch: order_detail_482 SVG). */
export function ProductionChart({ order, logs, issue, now }: { order: Order; logs: Log[]; issue: Issue | undefined; now: string }) {
  const W = 420, H = 230, X0 = 42, X1 = 400, Y0 = 200, Y1 = 20;
  const hourOf = (iso: string) => { const p = ist(iso); return p.h + p.m / 60; };
  const x = (h: number) => X0 + ((Math.min(17, Math.max(8, h)) - 8) / 9) * (X1 - X0);
  const top = order.qty_total;
  const y = (q: number) => Y0 - (Math.min(top, Math.max(0, q)) / top) * (Y0 - Y1);
  const nowH = hourOf(now);

  // Required pace: from shift-start qty to finishing exactly at due.
  const dueHoursFromShift = order.needed_rate && order.needed_rate > 0 ? (order.qty_total - order.qty_done) / order.needed_rate + Math.max(0, nowH - 8) : 9;
  const reqRate = (order.qty_total - order.qty_at_shift_start) / Math.max(0.25, dueHoursFromShift);
  const reqAt = (h: number) => order.qty_at_shift_start + reqRate * (h - 8);

  const today = logs.filter((l) => l.order_id === order.id && ist(l.at).date === ist(now).date).sort((a, b) => a.at.localeCompare(b.at));
  const pts: [number, number][] = [[8, order.qty_at_shift_start], ...today.map((l) => [hourOf(l.at), l.qty_done_total] as [number, number])];
  if (pts[pts.length - 1]![0] < nowH) pts.push([nowH, order.qty_done]);
  const poly = pts.map(([h, q]) => `${x(h).toFixed(1)},${y(q).toFixed(1)}`).join(' ');
  const gap = Math.round(order.qty_done - reqAt(nowH));
  const downH = issue ? hourOf(issue.at) : null;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round((top * f) / 50) * 50);
  const actualRate = Math.round(order.actual_rate);
  const down = order.machine_status === 'down';

  return (
    <>
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-title-md">Shift A cumulative output</h2>
          <p className="text-body-sm text-light-on-surface-muted tabular-nums">Actual vs required pace (08:00–17:00)</p>
        </div>
        <span className={gap < 0 || down ? 'text-title-md text-on-status-risk-bg tabular-nums' : 'text-title-md text-on-status-track-bg tabular-nums'}>
          {down ? `${order.machine_id} stopped · 0 pcs/hr` : gap < 0 ? `${gap} pcs gap` : `+${gap} pcs ahead`}
        </span>
      </div>
      <div className="w-full border border-light-outline rounded-sm bg-light-surface p-md">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label={`Cumulative pieces for order ${order.id}: ${order.qty_done} done now, ${gap < 0 ? `${-gap} behind` : `${gap} ahead of`} required pace`}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={X0} y1={y(t)} x2={X1} y2={y(t)} stroke="#E4E1DA" strokeWidth="1" />
              <text x="34" y={y(t) + 4} textAnchor="end" fill="#5B6470" fontSize="11">{t}</text>
            </g>
          ))}
          {[8, downH, nowH, 17].filter((h): h is number => h !== null).map((h, i) => (
            <text key={i} x={x(h)} y="218" textAnchor="middle" fill={h === nowH ? '#15202B' : '#5B6470'} fontWeight={h === nowH ? 600 : 400} fontSize="11">
              {h === 8 ? '08:00' : h === 17 ? '17:00' : h === nowH ? time(now) : time(issue!.at)}
            </text>
          ))}
          {gap < 0 ? <polygon points={`${x(downH ?? 8)},${y(reqAt(downH ?? 8))} ${x(nowH)},${y(reqAt(nowH))} ${x(nowH)},${y(order.qty_done)} ${x(downH ?? 8)},${y(pts.find((p) => p[0] >= (downH ?? 8))?.[1] ?? order.qty_done)}`} fill="#FDECEC" /> : null}
          <line x1={X0} y1={y(order.qty_at_shift_start)} x2={X1} y2={y(reqAt(17))} stroke="#15202B" strokeWidth="2" strokeDasharray="5 4" />
          <polyline points={poly} fill="none" stroke={order.status === 'green' ? '#2F8F5B' : '#C93C3C'} strokeWidth="2.5" />
          {downH !== null ? (
            <>
              <line x1={x(downH)} y1={Y1} x2={x(downH)} y2={Y0} stroke="#C93C3C" strokeWidth="1" strokeDasharray="2 2" />
              <text x={x(downH) - 6} y={Y1 + 12} textAnchor="end" fill="#8F1D1D" fontSize="11" fontWeight="600">{issue!.machine_id} down ({time(issue!.at)})</text>
            </>
          ) : null}
          <circle cx={x(nowH)} cy={y(order.qty_done)} r="4.5" fill={order.status === 'green' ? '#2F8F5B' : '#C93C3C'} />
          <text x={x(nowH)} y={y(order.qty_done) - 10} textAnchor="middle" fill="#8F1D1D" fontSize="11" fontWeight="600">{order.qty_done} pcs</text>
        </svg>
      </div>
      <div className="flex items-center justify-between pt-sm border-t border-light-outline">
        <div className="flex items-center gap-lg text-body-sm text-light-on-surface-muted">
          <span className="inline-flex items-center gap-xs"><span className="w-3 h-0.5 bg-light-primary inline-block" aria-hidden="true" /> Required ({Math.round(reqRate)}/hr)</span>
          <span className="inline-flex items-center gap-xs"><span className="w-3 h-0.5 bg-status-risk inline-block" aria-hidden="true" /> Actual ({order.machine_status === 'down' ? '0' : actualRate}/hr)</span>
        </div>
        <span className="text-body-sm text-light-on-surface-muted tabular-nums">{order.qty_total - order.qty_done} pcs remaining</span>
      </div>
    </>
  );
}
