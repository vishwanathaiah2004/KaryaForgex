import Link from 'next/link';
import { buttonVariants, Button } from '../ui/button';
import { cn } from '@/lib/utils';
import type { Alert } from '@/lib/types';
import { dateTime, inr, shortWhen } from '@/lib/format';

export const ACTION_LABEL = { overtime: 'Overtime', move_machine: 'Move machine', split_batch: 'Split batch', notify_buyer: 'Notify buyer' } as const;

export function ReasoningLabel({ source, label, className }: { source: Alert['source']; label: string; className?: string }) {
  return (
    <span className={cn('text-label-sm uppercase', className)}>
      {source === 'llm' ? label : 'Template brief · reasoning pending'}
    </span>
  );
}

/** One-row alert card with a 4px amber left border (Stitch: Operations Dashboard). */
export function AlertStrip({ alert, now, reasoning, onDismiss }: { alert: Alert; now: string; reasoning: string; onDismiss: () => void }) {
  const rec = alert.options.find((o) => o.action === (alert.decision ?? alert.recommended_action)) ?? alert.options.find((o) => o.recommended);
  const decided = Boolean(alert.decision);
  return (
    <section
      aria-label="Active alert"
      aria-live="polite"
      className={cn(
        'bg-light-surface-container border border-light-outline border-l-4 rounded-md px-lg py-md flex flex-col xl:flex-row xl:items-center justify-between gap-lg transition-colors duration-300',
        decided ? 'border-l-status-track' : 'border-l-amber',
      )}
    >
      <div className="flex flex-col gap-xs min-w-0">
        <p className="text-title-md">{alert.headline}</p>
        <p className="text-body-sm text-light-on-surface-muted tabular-nums">Cause: {alert.cause}</p>
        <ReasoningLabel source={alert.source} label={reasoning} className="text-light-on-surface-muted" />
      </div>
      <div className="flex flex-wrap items-center gap-md shrink-0">
        {decided ? (
          <span className="inline-flex items-center gap-xs px-sm py-xs rounded-md bg-status-track-bg text-on-status-track-bg border border-status-track text-label-lg tabular-nums">
            Approved: {rec?.label ?? ACTION_LABEL[alert.decision!]}
            {rec?.forecast_at ? ` → ships ${shortWhen(rec.forecast_at, now, true)}` : ''} · {alert.decided_at ? dateTime(alert.decided_at).split(', ')[1] : ''}
          </span>
        ) : (
          <>
            <span className="text-label-lg tabular-nums">
              {rec ? `${rec.label} → ships ${rec.forecast_at ? shortWhen(rec.forecast_at, now, true) : 'TBD'} · ${inr(rec.cost_inr)}` : alert.recommendation}
            </span>
            <div className="flex items-center gap-sm">
              <Link href="/owner" className={buttonVariants({ variant: 'primary' })}>
                Approve
              </Link>
              <Link href="/supervisor" className={buttonVariants({ variant: 'secondary' })}>
                Call supervisor
              </Link>
              <Button variant="ghost" className="px-sm" onClick={onDismiss}>
                Dismiss
              </Button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
