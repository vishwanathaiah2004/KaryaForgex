'use client';
import { useState } from 'react';
import { useFactoryStream } from '@/lib/stream';
import { useVoiceCall, ACTIVE } from '@/lib/call';
import { StatusBadge } from '../ui/badge';
import { Button } from '../ui/button';
import { Icon } from '../icon';
import { CallStatusPill, ConfirmCard, LanguagePicker, Transcript, LANGS } from './parts';
import { Loading } from '../dashboard/dashboard-view';
import { time } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { Language } from '@/lib/types';

const SUPERVISOR = { id: 'p-ravi', name: 'Ravi', line: 'Line 2' };

export function SupervisorView() {
  const { state, connection } = useFactoryStream();
  const voice = useVoiceCall('supervisor');
  const [lang, setLang] = useState<Language>('en');
  const active = ACTIVE.includes(voice.status);

  if (!state) return <Loading connection={connection} dark />;

  // Ravi's orders first, then the most urgent others (state.orders is sorted red → amber → green).
  const orders = [...state.orders.filter((o) => o.supervisor_id === SUPERVISOR.id), ...state.orders.filter((o) => o.supervisor_id !== SUPERVISOR.id)].slice(0, 3);
  const confirmations = voice.callId
    ? [
        ...state.logs.filter((l) => l.call_id === voice.callId).map((l) => ({ key: `l${l.id}`, at: l.at, tone: 'ok' as const, text: `Logged: #${l.order_id} → ${l.qty_done_total} pcs` })),
        ...state.issues.filter((i) => i.call_id === voice.callId).map((i) => ({ key: `i${i.id}`, at: i.at, tone: 'risk' as const, text: `Reported: ${i.machine_id} ${i.severity === 'high' ? 'down' : `${i.severity} issue`}` })),
      ].sort((a, b) => a.key.localeCompare(b.key))
    : [];
  const tag = LANGS.find((l) => l.id === lang)!.tag;

  return (
    <div className="min-h-screen bg-dark-surface text-dark-on-surface">
      <div className="min-h-screen flex flex-col justify-between px-lg py-xl max-w-[28rem] mx-auto">
        <header className="flex items-center justify-between border-b border-dark-outline pb-md">
          <div>
            <h1 className="text-title-lg">
              {SUPERVISOR.name} · {state.factory.shift} · {SUPERVISOR.line}
            </h1>
            <p className="text-body-sm text-dark-on-surface-muted tabular-nums">
              {state.factory.name} · {time(state.now)}
            </p>
          </div>
          <span
            className={cn(
              'inline-flex items-center gap-xs px-sm py-xs rounded-full border text-label-sm uppercase',
              connection === 'live' ? 'bg-status-track-dark-bg text-on-status-track-dark-bg border-status-track' : 'bg-status-watch-dark-bg text-on-status-watch-dark-bg border-status-watch',
            )}
          >
            <span className={cn('w-1.5 h-1.5 rounded-full', connection === 'live' ? 'bg-status-track' : 'bg-status-watch')} aria-hidden="true" />
            {connection === 'live' ? 'Online' : 'Offline'}
          </span>
        </header>

        <main className="flex-1 flex flex-col gap-lg py-lg">
          <section className="flex flex-col gap-sm" aria-label="Your orders">
            <div className="flex items-center justify-between">
              <h2 className="text-label-sm text-dark-on-surface-muted uppercase">Your orders</h2>
              <span className="text-body-sm text-dark-on-surface-muted tabular-nums">{orders.length} active</span>
            </div>
            <ul className="bg-dark-surface-container border border-dark-outline rounded-md divide-y divide-dark-outline">
              {orders.map((o) => (
                <li key={o.id} className="px-md py-sm flex items-center justify-between gap-sm">
                  <div>
                    <p className="text-title-md tabular-nums">
                      #{o.id} · {o.part}
                    </p>
                    <p className="text-body-sm text-dark-on-surface-muted tabular-nums">
                      {o.machine_id}
                      {o.machine_status === 'down' ? ' (down)' : ''} · {o.qty_done} / {o.qty_total} pcs
                    </p>
                  </div>
                  <StatusBadge value={o.status} tone="dark" className="shrink-0" />
                </li>
              ))}
            </ul>
          </section>

          <section className="bg-dark-surface-container border border-dark-outline rounded-md p-md flex flex-col gap-md" aria-label="Live voice check-in">
            <div className="flex items-center justify-between">
              <CallStatusPill status={voice.status} />
              <span className="px-xs py-xs rounded-sm bg-dark-surface-container-high text-label-sm text-dark-on-surface-muted">{tag === 'EN' ? 'KN + EN' : `${tag} + EN`}</span>
            </div>
            {voice.lines.length ? (
              <Transcript lines={voice.lines} userLabel={SUPERVISOR.name} />
            ) : (
              <p className="text-body-lg text-dark-on-surface-muted text-pretty">
                {active ? 'Say the order number and the total pieces done.' : 'Tap Start check-in and say, for example: “Order 482, 300 done, machine 2 is down.”'}
              </p>
            )}
            {confirmations.map((c) => (
              <ConfirmCard key={c.key} tone={c.tone}>
                {c.text}
              </ConfirmCard>
            ))}
            {voice.error ? (
              <p role="alert" className="text-body-sm text-on-status-risk-dark-bg">
                {voice.error}
              </p>
            ) : null}
          </section>
        </main>

        <footer className="pt-md flex flex-col gap-sm">
          <LanguagePicker value={lang} onChange={setLang} disabled={active} />
          {active ? (
            <Button variant="danger" size="lg" onClick={() => void voice.end()} className="text-title-lg">
              <Icon name="call_end" className="text-headline-md" />
              End check-in
            </Button>
          ) : (
            <Button size="lg" onClick={() => void voice.start(lang)} className="text-title-lg">
              <Icon name="mic" className="text-headline-md" />
              Start check-in
            </Button>
          )}
          <p className="text-center text-body-sm text-dark-on-surface-muted">Speak in Kannada, Hindi, or English</p>
        </footer>
      </div>
    </div>
  );
}
