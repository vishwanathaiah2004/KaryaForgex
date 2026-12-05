import type { FactoryState } from '@/lib/types';

export function StatsRow({ stats }: { stats: FactoryState['stats'] }) {
  const cells = [
    { label: 'Orders due this week', value: <>{stats.ordersDueThisWeek}</> },
    { label: 'At risk', value: <span className={stats.atRisk ? 'text-on-status-risk-bg' : undefined}>{stats.atRisk}</span> },
    { label: 'Machines running', value: <>{stats.machinesRunning}/{stats.machinesTotal}</> },
    {
      label: 'Updates today',
      value: (
        <>
          {stats.updatesToday} <span className="text-body-sm font-normal text-light-on-surface-muted">({stats.voiceUpdatesToday} voice)</span>
        </>
      ),
    },
  ];
  return (
    <section aria-label="Shift metrics" className="grid grid-cols-2 lg:grid-cols-4 bg-light-surface-container border border-light-outline rounded-md divide-y lg:divide-y-0 lg:divide-x divide-light-outline">
      {cells.map((c) => (
        <div key={c.label} className="px-lg py-md flex items-baseline justify-between gap-sm">
          <span className="text-body-sm text-light-on-surface-muted">{c.label}</span>
          <span className="text-headline-md tabular-nums">{c.value}</span>
        </div>
      ))}
    </section>
  );
}
