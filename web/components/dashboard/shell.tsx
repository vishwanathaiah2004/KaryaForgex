'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Icon } from '../icon';
import { cn } from '@/lib/utils';
import type { FactoryState } from '@/lib/types';
import type { Connection } from '@/lib/stream';
import { headerNow, hoursMinutes, time } from '@/lib/format';

const NAV = [
  { href: '/dashboard', icon: 'today', label: 'Today' },
  { href: '/orders/482', icon: 'inventory_2', label: 'Orders', match: '/orders' },
  { href: '/dashboard#machines', icon: 'settings_input_component', label: 'Machines' },
  { href: '/supervisor', icon: 'call', label: 'Calls' },
  { href: '/owner', icon: 'bar_chart', label: 'Reports' },
  { href: '/dashboard#settings', icon: 'tune', label: 'Settings' },
];

export function Sidebar({ factory }: { factory?: FactoryState['factory'] }) {
  const path = usePathname();
  return (
    <aside className="hidden md:flex w-56 shrink-0 bg-dark-surface text-dark-on-surface flex-col justify-between border-r border-dark-outline">
      <div className="p-lg flex flex-col gap-xl">
        <div className="flex items-center gap-sm px-sm py-xs">
          <span className="w-7 h-7 rounded-sm bg-amber text-on-amber inline-flex items-center justify-center shrink-0">
            <Icon name="precision_manufacturing" className="text-title-md" />
          </span>
          <span className="text-title-lg tracking-tight">KaryaAI</span>
        </div>
        <nav className="flex flex-col gap-xs" aria-label="Main navigation">
          {NAV.map((n) => {
            const active = n.match ? path.startsWith(n.match) : path === n.href;
            return (
              <Link
                key={n.label}
                href={n.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex items-center gap-sm px-md py-sm rounded-md text-label-lg transition-colors duration-100 focus-visible:outline-2 focus-visible:outline-amber',
                  active ? 'bg-dark-surface-container-high text-dark-on-surface' : 'text-dark-on-surface-muted hover:text-dark-on-surface hover:bg-dark-surface-container',
                )}
              >
                <Icon name={n.icon} className={cn('text-title-md', active && 'text-amber')} />
                <span>{n.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>
      <div className="p-lg border-t border-dark-outline flex flex-col gap-xs">
        <p className="text-label-lg">{factory?.name ?? 'Sharada Precision Works'}</p>
        <p className="text-body-sm text-dark-on-surface-muted">{factory?.location ?? 'Baikampady, Mangaluru'}</p>
        <p className="text-body-sm text-dark-on-surface-muted pt-xs">Owner: {factory?.owner ?? 'Prakash Shetty'}</p>
      </div>
    </aside>
  );
}

export function LivePill({ connection }: { connection: Connection }) {
  const live = connection === 'live';
  return (
    <span
      role="status"
      className={cn(
        'inline-flex items-center gap-xs px-sm py-xs rounded-full border text-label-sm uppercase',
        live ? 'bg-status-track-bg text-on-status-track-bg border-status-track' : 'bg-status-watch-bg text-on-status-watch-bg border-status-watch',
      )}
    >
      <span className={cn('w-2 h-2 rounded-full', live ? 'bg-status-track' : 'bg-status-watch')} aria-hidden="true" />
      {live ? 'Live' : connection === 'connecting' ? 'Connecting' : 'Reconnecting'}
    </span>
  );
}

export function TopBar({ state, connection }: { state: FactoryState; connection: Connection }) {
  const lastVoice = state.logs.find((l) => l.source === 'voice');
  const pct = Math.round((state.shift.elapsedHours / state.shift.hours) * 100);
  return (
    <header className="bg-light-surface-container border-b border-light-outline px-xl py-md flex flex-wrap items-center justify-between gap-lg">
      <div className="flex flex-wrap items-center gap-lg">
        <h1 className="text-headline-md">Today · {state.factory.shift}</h1>
        <span className="text-body-sm text-light-on-surface-muted tabular-nums">{headerNow(state.now)}</span>
        <div className="flex items-center gap-sm pl-md border-l border-light-outline">
          <div className="w-24 h-1.5 rounded-full bg-light-surface-container-high overflow-hidden" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Shift progress">
            <div className="h-full bg-light-primary rounded-full" style={{ width: `${pct}%` }} />
          </div>
          <span className="text-body-sm text-light-on-surface-muted tabular-nums">
            {hoursMinutes(state.shift.elapsedHours)} of {state.shift.hours}h
          </span>
        </div>
      </div>
      <div className="flex items-center gap-lg">
        {lastVoice ? (
          <span className="text-body-sm text-light-on-surface-muted tabular-nums">
            Last update {time(lastVoice.at)} from {lastVoice.by} (voice)
          </span>
        ) : null}
        <LivePill connection={connection} />
      </div>
    </header>
  );
}
