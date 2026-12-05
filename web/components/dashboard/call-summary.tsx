import type { Call } from '@/lib/types';
import { time } from '@/lib/format';

export function CallSummaryCard({ call, reasoning }: { call: Call; reasoning: string }) {
  let extra: { follow_ups?: string[]; source?: string } = {};
  try {
    extra = call.summary_json ? JSON.parse(call.summary_json) : {};
  } catch {
    /* ignore */
  }
  return (
    <section className="bg-light-surface-container border border-light-outline rounded-md p-lg flex flex-col gap-sm" aria-label="Latest call summary" aria-live="polite">
      <div className="flex items-center justify-between">
        <h2 className="text-title-md">Shift summary · {call.role === 'owner' ? 'owner call' : 'check-in'}</h2>
        <span className="text-body-sm text-light-on-surface-muted tabular-nums">
          {time(call.ended_at ?? call.started_at)} · {call.person_name}
        </span>
      </div>
      <p className="text-body-sm">{call.summary}</p>
      {extra.follow_ups?.length ? (
        <ul className="list-disc pl-lg text-body-sm text-light-on-surface-muted">
          {extra.follow_ups.slice(0, 3).map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      ) : null}
      <span className="text-label-sm uppercase text-light-on-surface-muted">{extra.source === 'llm' ? reasoning : 'Template summary'}</span>
    </section>
  );
}
