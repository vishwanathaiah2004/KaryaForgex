import type { Machine } from '@/lib/types';
import { cn } from '@/lib/utils';

export function MachineFloor({ machines }: { machines: Machine[] }) {
  const running = machines.filter((m) => m.status === 'running').length;
  return (
    <section id="machines" className="bg-light-surface-container border border-light-outline rounded-md p-lg flex flex-col gap-md" aria-label="Machine floor">
      <div className="flex items-center justify-between">
        <h2 className="text-title-md">Machine floor</h2>
        <span className="text-body-sm text-light-on-surface-muted tabular-nums">{running}/{machines.length} running</span>
      </div>
      <div className="grid grid-cols-2 gap-sm">
        {machines.map((m, i) => {
          const down = m.status === 'down';
          const wide = i === machines.length - 1 && machines.length % 2 === 1;
          return (
            <div
              key={m.id}
              className={cn(
                'p-sm rounded-md border flex gap-xs transition-colors duration-300',
                wide ? 'col-span-2 items-center justify-between' : 'flex-col',
                down ? 'border-status-risk bg-status-risk-bg' : 'border-light-outline bg-light-surface',
              )}
              title={down && m.down_reason ? m.down_reason : m.name}
            >
              <div className={cn('flex items-center', wide ? 'gap-sm' : 'justify-between')}>
                <span className={cn('text-label-lg tabular-nums', down && 'text-on-status-risk-bg')}>{m.id}</span>
                {wide ? <span className="text-body-sm text-light-on-surface-muted tabular-nums">{m.order_id ? `#${m.order_id} · ${m.supervisor_name}` : 'Free'}</span> : null}
                {!wide ? <MachinePill down={down} /> : null}
              </div>
              {!wide ? <p className={cn('text-body-sm tabular-nums', down ? 'text-on-status-risk-bg' : 'text-light-on-surface')}>{m.order_id ? `#${m.order_id} · ${m.supervisor_name}` : 'Free'}</p> : <MachinePill down={down} />}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function MachinePill({ down }: { down: boolean }) {
  return (
    <span className={cn('px-xs py-xs rounded-full text-label-sm', down ? 'bg-status-risk text-on-status-risk' : 'bg-status-track-bg text-on-status-track-bg')}>
      {down ? 'DOWN' : 'RUN'}
    </span>
  );
}
