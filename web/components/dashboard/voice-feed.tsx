import type { FactoryState, Status } from '@/lib/types';
import { STATUS_LABEL } from '../ui/badge';
import { cn } from '@/lib/utils';
import { time } from '@/lib/format';

const TAG: Record<Status, string> = {
  red: 'bg-status-risk-bg text-on-status-risk-bg border-status-risk',
  amber: 'bg-status-watch-bg text-on-status-watch-bg border-status-watch',
  green: 'bg-status-track-bg text-on-status-track-bg border-status-track',
};

type Item = { key: string; at: string; by: string; lang: string | null; quote: string | null; action: string; status: Status };

/** Voice activity: transcript line, language tag, and the action it produced. */
export function buildFeed(state: FactoryState): Item[] {
  const items: Item[] = [];
  const issuesByCall = new Map<string, typeof state.issues>();
  for (const i of state.issues) if (i.call_id) issuesByCall.set(i.call_id, [...(issuesByCall.get(i.call_id) ?? []), i]);
  const usedIssues = new Set<number>();
  for (const l of state.logs.filter((x) => x.source === 'voice')) {
    const iss = l.call_id ? (issuesByCall.get(l.call_id) ?? []) : [];
    iss.forEach((i) => usedIssues.add(i.id));
    const down = iss.filter((i) => i.severity === 'high' || /down/i.test(i.description)).map((i) => `${i.machine_id} down`);
    const order = state.orders.find((o) => o.id === l.order_id);
    const status = order?.status ?? l.order_status;
    items.push({
      key: `l${l.id}`, at: l.at, by: l.by, lang: l.lang, quote: l.note,
      action: `#${l.order_id}: ${l.qty_done_total} pcs · ${down.length ? down.join(', ') : STATUS_LABEL[status]}`,
      status: down.length ? 'red' : status,
    });
  }
  for (const i of state.issues) {
    if (usedIssues.has(i.id) || !i.call_id) continue;
    items.push({ key: `i${i.id}`, at: i.at, by: i.by ?? '', lang: null, quote: i.description, action: `${i.machine_id}: ${i.severity} issue`, status: i.severity === 'low' ? 'amber' : 'red' });
  }
  return items.sort((a, b) => b.at.localeCompare(a.at) || b.key.localeCompare(a.key));
}

export function VoiceFeed({ state, live }: { state: FactoryState; live: { speaker: string; text: string } | null }) {
  const feed = buildFeed(state).slice(0, 5);
  return (
    <section className="bg-light-surface-container border border-light-outline rounded-md p-lg flex flex-col gap-md" aria-label="Voice updates">
      <div className="flex items-center justify-between">
        <h2 className="text-title-md">Voice updates</h2>
        <span className="text-body-sm text-light-on-surface-muted tabular-nums">{state.stats.voiceUpdatesToday} today</span>
      </div>
      {live ? (
        <div className="rounded-md border border-amber bg-amber-tint px-sm py-sm flex flex-col gap-xs" aria-live="polite">
          <span className="text-label-sm uppercase text-on-amber-tint flex items-center gap-xs">
            <span className="w-2 h-2 rounded-full bg-amber" aria-hidden="true" /> Live call · {live.speaker === 'user' ? 'Supervisor' : 'KaryaAI'}
          </span>
          <p className="text-body-sm text-on-amber-tint">“{live.text}”</p>
        </div>
      ) : null}
      <ol className="flex flex-col divide-y divide-light-outline">
        {feed.map((f, i) => (
          <li key={f.key} className={cn('flex flex-col gap-xs', i === 0 ? 'pb-md' : i === feed.length - 1 ? 'pt-md' : 'py-md')}>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-xs">
                <span className="text-label-lg tabular-nums">{time(f.at)}</span>
                <span className="text-label-lg">{f.by}</span>
              </div>
              {f.lang ? <span className="px-xs py-xs rounded-sm bg-light-surface-container-high text-label-sm text-light-on-surface-muted">{f.lang}</span> : null}
            </div>
            {f.quote ? <p className="text-body-sm text-light-on-surface-muted text-pretty">“{f.quote}”</p> : null}
            <span className={cn('self-start px-sm py-xs rounded-sm border text-label-sm tabular-nums', TAG[f.status])}>{f.action}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
