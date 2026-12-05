'use client';
import Link from 'next/link';
import { useFactoryStream } from '@/lib/stream';
import { Sidebar } from '../dashboard/shell';
import { Loading } from '../dashboard/dashboard-view';
import { ReasoningLabel, ACTION_LABEL } from '../dashboard/alert-strip';
import { StatusBadge } from '../ui/badge';
import { buttonVariants } from '../ui/button';
import { ProductionChart } from './production-chart';
import { dateTime, hoursMinutes, inr, time } from '@/lib/format';
import { cn } from '@/lib/utils';

export function OrderView({ id }: { id: string }) {
  const { state, connection } = useFactoryStream();
  if (!state) return <Loading connection={connection} />;
  const order = state.orders.find((o) => o.id === id);
  if (!order) {
    return (
      <div className="min-h-screen flex bg-light-surface">
        <Sidebar factory={state.factory} />
        <main className="p-xl">
          <h1 className="text-headline-md">Order #{id} not found</h1>
          <Link href="/dashboard" className="text-body-md underline">Back to dashboard</Link>
        </main>
      </div>
    );
  }
  const alert = state.alerts.find((a) => a.order_id === order.id);
  const machine = state.machines.find((m) => m.id === order.machine_id);
  const downIssue = state.issues.find((i) => i.machine_id === (machine?.status === 'down' ? machine.id : '__') ) ?? state.issues.find((i) => i.order_id === order.id && i.severity === 'high');
  const leftToday = Math.max(0, state.shift.hours - state.shift.elapsedHours);
  const late = order.projected_at ? order.projected_at > order.due_at : order.status === 'red';

  const activity = [
    ...state.alerts.filter((a) => a.order_id === order.id).flatMap((a) => [
      { at: a.created_at, k: `a${a.id}`, title: 'Forecast alert', body: `Order #${order.id} flagged ${a.level === 'red' ? 'AT RISK' : 'WATCH'}. Owner call queued.`, tag: null as string | null },
      ...(a.decision ? [{ at: a.decided_at!, k: `d${a.id}`, title: 'Owner decision (voice)', body: `Approved: ${a.options.find((o) => o.action === a.decision)?.label ?? ACTION_LABEL[a.decision]}.`, tag: null }] : []),
    ]),
    ...state.logs.filter((l) => l.order_id === order.id).map((l) => ({
      at: l.at, k: `l${l.id}`, title: `${l.by} (${l.source === 'voice' ? 'Voice' : 'Manual'}${l.lang ? ` · ${l.lang}` : ''})`,
      body: l.note ? `“${l.note}”` : `Logged ${l.qty_done_total} pcs on ${order.machine_id}.`, tag: `${l.qty_done_total} pcs`,
    })),
    ...state.issues.filter((i) => i.order_id === order.id || i.machine_id === order.machine_id).map((i) => ({
      at: i.at, k: `i${i.id}`, title: `${i.by ?? 'Floor'} reported ${i.machine_id}`, body: i.description, tag: i.severity === 'high' ? `${i.machine_id} down` : `${i.severity} issue`,
    })),
  ].sort((a, b) => b.at.localeCompare(a.at) || b.k.localeCompare(a.k));

  const whyLines = [
    alert?.cause ?? (order.risk_reason === 'machine down' ? `${order.machine_id} is down.` : `Current rate ${Math.round(order.actual_rate)} pcs/hr vs ${order.needed_rate ? Math.round(order.needed_rate) : '—'} needed.`),
    `At ${time(state.now)}, ${order.qty_done} of ${order.qty_total} pcs are logged; ${order.qty_total - order.qty_done} pcs remain with ${hoursMinutes(leftToday)} left in ${state.factory.shift}.`,
    late
      ? `Without action the batch ships ${order.projected_at ? dateTime(order.projected_at) : 'after repair'} and misses the ${dateTime(order.due_at)} dispatch.`
      : `Current plan ships ${order.projected_at ? dateTime(order.projected_at) : '—'}, before the ${dateTime(order.due_at)} due date.`,
  ];

  return (
    <div className="min-h-screen flex bg-light-surface text-light-on-surface">
      <Sidebar factory={state.factory} />
      <div className="flex-1 flex flex-col min-w-0">
        <header className="bg-light-surface-container border-b border-light-outline px-xl py-lg flex flex-wrap items-center justify-between gap-lg">
          <div className="flex flex-col gap-xs">
            <div className="flex items-center gap-sm">
              <nav aria-label="Breadcrumb" className="text-body-sm text-light-on-surface-muted">
                <Link href="/dashboard" className="hover:underline">Orders</Link> / #{order.id}
              </nav>
              <StatusBadge value={order.status} />
            </div>
            <h1 className="text-headline-lg tabular-nums">Order #{order.id} · {order.part}</h1>
            <p className="text-body-md text-light-on-surface-muted tabular-nums">
              {order.buyer} · Machine {order.machine_id}{order.machine_status === 'down' ? ' (down)' : ''} · Supervisor: {order.supervisor_name} · {order.qty_done} / {order.qty_total} pcs
            </p>
          </div>
          <div className="flex items-center gap-xl">
            <div className="text-right">
              <p className="text-body-sm text-light-on-surface-muted">Due date</p>
              <p className="text-title-md tabular-nums">{dateTime(order.due_at)}</p>
            </div>
            <div className="text-right pl-xl border-l border-light-outline">
              <p className="text-body-sm text-light-on-surface-muted">Current forecast</p>
              <p className={cn('text-title-md tabular-nums transition-colors duration-300', late ? 'text-on-status-risk-bg' : 'text-on-status-track-bg')}>
                {order.projected_at ? dateTime(order.projected_at) : '—'}
              </p>
            </div>
          </div>
        </header>

        <main className="flex-1 p-xl grid grid-cols-1 lg:grid-cols-12 gap-lg items-start">
          <section className="lg:col-span-5 bg-light-surface-container border border-light-outline rounded-md p-lg flex flex-col gap-lg" aria-label="Production chart">
            <ProductionChart order={order} logs={state.logs} issue={downIssue} now={state.now} />
          </section>

          <section className="lg:col-span-4 flex flex-col gap-lg" aria-label="Diagnosis and recovery options">
            <div className="bg-light-surface-container border border-light-outline rounded-md p-lg flex flex-col gap-md">
              <h2 className="text-title-md">Why it&apos;s late</h2>
              <ol className="flex flex-col gap-sm text-body-sm text-light-on-surface-muted list-decimal pl-lg">
                {whyLines.map((w) => <li key={w}>{w}</li>)}
              </ol>
              {alert ? <ReasoningLabel source={alert.source} label={state.reasoning} className="text-light-on-surface-muted" /> : null}
            </div>

            <div className="bg-light-surface-container border border-light-outline rounded-md p-lg flex flex-col gap-md">
              <h2 className="text-title-md">Options</h2>
              {alert?.options.length ? (
                alert.options.map((o) => {
                  const chosen = alert.decision === o.action;
                  const highlight = alert.decision ? chosen : o.action === alert.recommended_action;
                  return (
                    <div key={o.action} className={cn('p-md rounded-md flex flex-col gap-sm', highlight ? 'border-2 border-amber bg-amber-tint' : 'border border-light-outline bg-light-surface')}>
                      <div className="flex items-start justify-between gap-sm">
                        <p className="text-title-md">{o.label}</p>
                        {highlight ? <span className="px-xs py-xs rounded-sm bg-amber text-on-amber text-label-sm uppercase shrink-0">{chosen ? 'Approved' : 'Recommended'}</span> : null}
                      </div>
                      <div className="flex items-center justify-between text-body-sm text-light-on-surface-muted tabular-nums">
                        <span>Forecast: <strong className={o.on_time ? 'text-on-status-track-bg' : 'text-on-status-risk-bg'}>{o.forecast_at ? dateTime(o.forecast_at) : '—'}</strong></span>
                        <span>{o.cost_note} · {inr(o.cost_inr)}</span>
                      </div>
                      {!alert.decision ? (
                        <Link href="/owner" className={cn(buttonVariants({ variant: highlight ? 'primary' : 'secondary', size: 'md' }))}>
                          {highlight ? 'Approve by voice' : 'Discuss on call'}
                        </Link>
                      ) : null}
                    </div>
                  );
                })
              ) : (
                <p className="text-body-sm text-light-on-surface-muted">No recovery needed. Options appear when this order is at risk.</p>
              )}
            </div>
          </section>

          <section className="lg:col-span-3 bg-light-surface-container border border-light-outline rounded-md p-lg flex flex-col gap-md" aria-label="Activity log">
            <h2 className="text-title-md">Activity log</h2>
            <ol className="flex flex-col divide-y divide-light-outline">
              {activity.map((a, i) => (
                <li key={a.k} className={cn('flex flex-col gap-xs', i === 0 ? 'pb-md' : i === activity.length - 1 ? 'pt-md' : 'py-md')}>
                  <div className="flex items-center justify-between gap-sm">
                    <span className="text-label-lg">{a.title}</span>
                    <span className="text-body-sm text-light-on-surface-muted tabular-nums">{time(a.at)}</span>
                  </div>
                  <p className="text-body-sm text-light-on-surface-muted">{a.body}</p>
                  {a.tag ? <span className="self-start px-xs py-xs rounded-sm bg-status-risk-bg text-on-status-risk-bg text-label-sm tabular-nums">{a.tag}</span> : null}
                </li>
              ))}
            </ol>
          </section>
        </main>
      </div>
    </div>
  );
}
