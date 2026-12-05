'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { StatusBadge } from '../ui/badge';
import { cn } from '@/lib/utils';
import type { FactoryState, Order, Status } from '@/lib/types';
import { shortWhen, time } from '@/lib/format';

const BAR: Record<Status, string> = { red: 'bg-status-risk', amber: 'bg-status-watch', green: 'bg-status-track' };
const TEXT: Record<Status, string> = { red: 'text-on-status-risk-bg', amber: 'text-on-status-watch-bg', green: 'text-on-status-track-bg' };

/** Flash a row when its status changes (smooth live transition). */
function useChanged(key: string) {
  const prev = useRef(key);
  const [flash, setFlash] = useState(0);
  useEffect(() => {
    if (prev.current !== key) {
      prev.current = key;
      setFlash((n) => n + 1);
    }
  }, [key]);
  return flash;
}

function Row({ o, now }: { o: Order; now: string }) {
  const router = useRouter();
  const flash = useChanged(`${o.status}|${o.qty_done}|${o.machine_id}`);
  const pct = Math.round((o.qty_done / o.qty_total) * 100);
  const rate = o.machine_status === 'down' ? 0 : Math.round(o.rate_override ?? o.actual_rate);
  const needed = o.needed_rate === null ? '—' : Math.round(o.needed_rate);
  const fc = o.projected_at;
  const tone = o.status === 'green' ? 'text-light-on-surface' : TEXT[o.status];
  return (
    <tr
      key={flash}
      onClick={() => router.push(`/orders/${o.id}`)}
      className={cn('cursor-pointer transition-colors duration-300 hover:bg-light-surface', o.status === 'red' && 'bg-status-risk-bg hover:bg-status-risk-bg', flash > 0 && 'row-flash')}
    >
      <td className="px-sm py-md text-title-md tabular-nums">
        <Link href={`/orders/${o.id}`} className="focus-visible:outline-2 focus-visible:outline-amber rounded-sm" onClick={(e) => e.stopPropagation()}>
          #{o.id}
        </Link>
      </td>
      <td className="px-sm py-md text-body-sm">{o.buyer}</td>
      <td className="px-sm py-md text-body-sm">{o.part}</td>
      <td className="px-sm py-md text-label-lg tabular-nums">
        {o.machine_id}
        {o.machine_status === 'down' ? <span className="sr-only"> (down)</span> : null}
      </td>
      <td className="px-sm py-md">
        <div className="flex flex-col gap-xs w-24">
          <span className="text-body-sm tabular-nums">
            {o.qty_done} / {o.qty_total}
          </span>
          <div className="w-full h-1.5 rounded-full bg-light-surface-container-high overflow-hidden">
            <div className={cn('h-full rounded-full transition-all duration-500', BAR[o.status])} style={{ width: `${pct}%` }} />
          </div>
        </div>
      </td>
      <td className={cn('px-sm py-md text-body-sm tabular-nums', tone)}>
        {rate} / {needed} per hr
      </td>
      <td className="px-sm py-md text-body-sm tabular-nums">{shortWhen(o.due_at, now)}</td>
      <td className={cn('px-sm py-md tabular-nums', o.status === 'green' ? 'text-body-sm text-on-status-track-bg' : cn('text-label-lg', TEXT[o.status]))}>
        {fc ? shortWhen(fc, now, true) : '—'}
      </td>
      <td className="px-sm py-md">
        <StatusBadge value={o.status} />
      </td>
      <td className="px-sm py-md text-body-sm text-light-on-surface-muted tabular-nums">{o.last_update ? `${time(o.last_update.at)} · ${o.last_update.by}` : '—'}</td>
    </tr>
  );
}

export function OrdersTable({ state }: { state: FactoryState }) {
  const heads = ['Order', 'Buyer', 'Part', 'Machine', 'Progress', 'Rate now vs needed', 'Due', 'Forecast ship', 'Status', 'Last update'];
  return (
    <section className="bg-light-surface-container border border-light-outline rounded-md overflow-hidden" aria-label="Orders table">
      <div className="px-lg py-md border-b border-light-outline flex items-center justify-between">
        <h2 className="text-title-md">Active Orders</h2>
        <span className="text-body-sm text-light-on-surface-muted tabular-nums">
          {state.orders.length} orders · {state.factory.shift}
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-light-surface-container-high border-b border-light-outline">
              {heads.map((h) => (
                <th key={h} scope="col" className="px-sm py-sm text-label-sm text-light-on-surface-muted uppercase align-middle">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-light-outline">
            {state.orders.map((o) => (
              <Row key={o.id} o={o} now={state.now} />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
