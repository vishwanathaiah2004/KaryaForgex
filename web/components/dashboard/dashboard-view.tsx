'use client';
import { useState } from 'react';
import { Sidebar, TopBar } from './shell';
import { AlertStrip } from './alert-strip';
import { StatsRow } from './stats';
import { OrdersTable } from './orders-table';
import { ForecastTimeline } from './timeline';
import { MachineFloor } from './machine-floor';
import { VoiceFeed } from './voice-feed';
import { CallSummaryCard } from './call-summary';
import { useFactoryStream } from '@/lib/stream';

export function DashboardView() {
  const [live, setLive] = useState<{ speaker: string; text: string; t: number } | null>(null);
  const [dismissed, setDismissed] = useState<number[]>([]);
  const { state, connection } = useFactoryStream((e) => {
    if (e.type === 'transcript') {
      const d = e.data as { speaker: string; text: string };
      setLive({ ...d, t: Date.now() });
    }
    if (e.type === 'call_summary') setLive(null);
  });

  if (!state) return <Loading connection={connection} />;
  const alert = state.alerts.find((a) => !dismissed.includes(a.id) && (!a.decision || a.id === state.alerts[0]?.id));
  const lastSummary = state.calls.find((c) => c.summary);

  return (
    <div className="min-h-screen flex bg-light-surface text-light-on-surface">
      <Sidebar factory={state.factory} />
      <div className="flex-1 flex flex-col min-w-0">
        <TopBar state={state} connection={connection} />
        <main className="flex-1 p-xl flex flex-col gap-lg">
          {alert ? <AlertStrip alert={alert} now={state.now} reasoning={state.reasoning} onDismiss={() => setDismissed((d) => [...d, alert.id])} /> : null}
          <StatsRow stats={state.stats} />
          <div className="flex flex-col xl:flex-row gap-lg items-start">
            <div className="flex-1 min-w-0 flex flex-col gap-lg w-full">
              <OrdersTable state={state} />
              <ForecastTimeline state={state} />
            </div>
            <aside className="w-full xl:w-80 shrink-0 flex flex-col gap-lg" aria-label="Machine floor and voice updates">
              <MachineFloor machines={state.machines} />
              <VoiceFeed state={state} live={live} />
              {lastSummary ? <CallSummaryCard call={lastSummary} reasoning={state.reasoning} /> : null}
            </aside>
          </div>
        </main>
      </div>
    </div>
  );
}

export function Loading({ connection, dark = false }: { connection: string; dark?: boolean }) {
  return (
    <main className={dark ? 'min-h-screen bg-dark-surface text-dark-on-surface-muted flex items-center justify-center' : 'min-h-screen bg-light-surface text-light-on-surface-muted flex items-center justify-center'}>
      <p role="status" className="text-body-md">{connection === 'unauthorized' ? 'PIN rejected. Reload to enter it again.' : connection === 'offline' ? 'API not reachable. Retrying…' : 'Loading factory…'}</p>
    </main>
  );
}
