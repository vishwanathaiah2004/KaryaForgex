'use client';
import { useEffect, useState } from 'react';
import { useFactoryStream } from '@/lib/stream';
import { useVoiceCall, ACTIVE } from '@/lib/call';
import { Button } from '../ui/button';
import { Icon } from '../icon';
import { Transcript } from './parts';
import { Loading } from '../dashboard/dashboard-view';
import { ACTION_LABEL } from '../dashboard/alert-strip';
import { day, shortWhen, time } from '@/lib/format';
import type { Alert } from '@/lib/types';

const OWNER = 'Prakash Shetty';
const weekday = (iso: string) => day(iso).split(' ')[0];

function useTimer(startedAt: number | null, running: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [running]);
  const s = startedAt && running ? Math.max(0, Math.floor((now - startedAt) / 1000)) : 0;
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export function OwnerView() {
  const [declined, setDeclined] = useState<number[]>([]);
  const [answered, setAnswered] = useState<Alert | null>(null);
  const { state, connection } = useFactoryStream((e) => {
    if (e.type === 'alert' && typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate?.([300, 150, 300]);
  });
  const voice = useVoiceCall('owner');
  const active = ACTIVE.includes(voice.status);
  const timer = useTimer(voice.startedAt, active);

  if (!state) return <Loading connection={connection} dark />;

  const open = state.alerts.find((a) => !a.decision && !declined.includes(a.id));
  const focus = answered ? (state.alerts.find((a) => a.id === answered.id) ?? answered) : open;
  const order = focus ? state.orders.find((o) => o.id === focus.order_id) : undefined;
  const decision = focus?.decision ? focus.options.find((o) => o.action === focus.decision) : undefined;
  const ringing = Boolean(open) && !active && voice.status !== 'connecting' && !answered;
  const lastCall = state.calls.find((c) => c.role === 'owner' && c.id === voice.callId);

  const answer = () => {
    setAnswered(open ?? null);
    void voice.start('en');
  };

  return (
    <div className="min-h-screen bg-dark-surface text-dark-on-surface">
      <div className="min-h-screen flex flex-col justify-between px-xl py-xl max-w-[28rem] mx-auto">
        <header className="flex items-center justify-between gap-sm">
          <span className="text-body-sm text-dark-on-surface-muted tabular-nums">
            {time(state.now)} · {OWNER}
          </span>
          <span className="text-label-sm text-dark-on-surface-muted uppercase">{connection === 'live' ? 'Live' : 'Reconnecting'}</span>
        </header>

        {active || (answered && voice.status !== 'idle') ? (
          <main className="flex-1 flex flex-col justify-between py-lg gap-lg">
            <div className="flex items-center justify-between border-b border-dark-outline pb-md">
              <div>
                <h1 className="text-title-lg">KaryaAI · {voice.status === 'connecting' ? 'Connecting' : voice.status === 'ended' ? 'Call ended' : 'Connected'}</h1>
                <p className="text-body-sm text-dark-on-surface-muted tabular-nums">{order ? `Order #${order.id} · ${order.part}` : state.factory.name}</p>
              </div>
              <span className="px-sm py-xs rounded-full bg-dark-surface-container border border-dark-outline text-label-sm tabular-nums" aria-label="Call duration">
                {timer}
              </span>
            </div>
            <div className="flex flex-col gap-md flex-1 justify-center">
              {voice.lines.length ? (
                <Transcript lines={voice.lines} userLabel={OWNER} bubbles />
              ) : (
                <p className="text-body-md text-dark-on-surface-muted text-center">{voice.status === 'connecting' ? 'Connecting the call…' : 'Listening…'}</p>
              )}
              {decision ? (
                <div className="p-md rounded-md bg-status-track-dark-bg border border-status-track flex items-start gap-sm" role="status">
                  <Icon name="check_circle" className="text-title-lg text-on-status-track-dark-bg shrink-0" />
                  <div className="flex flex-col gap-xs text-on-status-track-dark-bg">
                    <p className="text-label-lg tabular-nums">Approved: {decision.label}</p>
                    <p className="text-body-sm tabular-nums">
                      New forecast {order?.projected_at ? shortWhen(order.projected_at, state.now, true) : decision.forecast_at ? shortWhen(decision.forecast_at, state.now, true) : '—'}
                    </p>
                  </div>
                </div>
              ) : null}
              {voice.error ? <p role="alert" className="text-body-sm text-on-status-risk-dark-bg">{voice.error}</p> : null}
            </div>
            {active ? (
              <Button variant="danger" size="md" className="py-md" onClick={() => void voice.end()}>
                <Icon name="call_end" className="text-title-md" />
                End call
              </Button>
            ) : (
              <div className="flex flex-col gap-sm">
                {lastCall?.summary ? <p className="text-body-sm text-dark-on-surface-muted">{lastCall.summary}</p> : null}
                <Button variant="darkSecondary" size="md" className="py-md" onClick={() => setAnswered(null)}>
                  Done
                </Button>
              </div>
            )}
          </main>
        ) : ringing && open ? (
          <main className="flex-1 flex flex-col justify-between py-2xl">
            <div className="flex flex-col items-center text-center gap-lg pt-2xl">
              <span className="w-16 h-16 rounded-md bg-dark-surface-container border border-dark-outline flex items-center justify-center animate-ring">
                <Icon name="precision_manufacturing" className="text-amber text-display-lg-mobile" />
              </span>
              <div className="flex flex-col gap-xs">
                <span className="text-label-sm text-dark-on-surface-muted uppercase">Incoming Alert Call</span>
                <h1 className="text-display-lg-mobile">KaryaAI</h1>
                <p className="text-title-lg text-amber tabular-nums">Order #{open.order_id} at risk</p>
              </div>
              <p className="text-body-md text-dark-on-surface-muted max-w-[20rem] text-pretty">
                {order?.projected_at && order.projected_at > order.due_at
                  ? `Ships ${weekday(order.projected_at)} instead of ${weekday(order.due_at)} – needs a decision`
                  : 'Needs a decision'}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-lg pt-2xl">
              <Button variant="darkSecondary" className="py-lg px-lg flex-col gap-xs" onClick={() => setDeclined((d) => [...d, open.id])}>
                <Icon name="call_end" className="text-title-lg text-status-risk" />
                Decline
              </Button>
              <Button variant="success" className="py-lg px-lg flex-col gap-xs" onClick={answer} autoFocus>
                <Icon name="call" className="text-title-lg" />
                Answer
              </Button>
            </div>
            {voice.error ? <p role="alert" className="text-body-sm text-on-status-risk-dark-bg pt-md">{voice.error}</p> : null}
          </main>
        ) : (
          <main className="flex-1 flex flex-col items-center justify-center text-center gap-lg">
            <span className="w-16 h-16 rounded-md bg-dark-surface-container border border-dark-outline flex items-center justify-center">
              <Icon name="precision_manufacturing" className="text-dark-on-surface-muted text-display-lg-mobile" />
            </span>
            <div className="flex flex-col gap-xs">
              <h1 className="text-headline-lg-mobile">No alerts right now</h1>
              <p className="text-body-md text-dark-on-surface-muted max-w-[20rem]">
                {state.stats.atRisk ? `${state.stats.atRisk} order at risk, already handled.` : 'All orders are on track.'} KaryaAI will call you here when an order is at risk.
              </p>
            </div>
            {state.alerts.find((a) => a.decision) ? (
              <p className="text-body-sm text-on-status-track-dark-bg">
                Last decision: {ACTION_LABEL[state.alerts.find((a) => a.decision)!.decision!]} for #{state.alerts.find((a) => a.decision)!.order_id}
              </p>
            ) : null}
            <Button variant="darkSecondary" onClick={() => void voice.start('en')}>
              <Icon name="call" className="text-title-md" />
              Call KaryaAI
            </Button>
          </main>
        )}

        <footer className="text-center">
          <p className="text-body-sm text-dark-on-surface-muted">{state.factory.name} · Baikampady</p>
        </footer>
      </div>
    </div>
  );
}
