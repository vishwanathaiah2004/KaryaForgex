'use client';
import type { CallStatus } from '@heykoalaai/client';
import { cn } from '@/lib/utils';
import type { Language, TranscriptLine } from '@/lib/types';
import { Icon } from '../icon';
import { useEffect, useRef } from 'react';

export const LANGS: { id: Language; label: string; tag: string }[] = [
  { id: 'en', label: 'English', tag: 'EN' },
  { id: 'kn', label: 'ಕನ್ನಡ', tag: 'KN' },
  { id: 'hi', label: 'हिंदी', tag: 'HI' },
];

export function LanguagePicker({ value, onChange, disabled }: { value: Language; onChange: (l: Language) => void; disabled?: boolean }) {
  return (
    <div role="radiogroup" aria-label="Call language" className="grid grid-cols-3 p-xs gap-xs rounded-md bg-dark-surface-container border border-dark-outline">
      {LANGS.map((l) => (
        <button
          key={l.id}
          type="button"
          role="radio"
          aria-checked={value === l.id}
          disabled={disabled}
          onClick={() => onChange(l.id)}
          className={cn(
            'py-sm rounded-sm text-label-lg transition-colors duration-100 focus-visible:outline-2 focus-visible:outline-amber disabled:opacity-60',
            value === l.id ? 'bg-dark-surface-container-high text-dark-on-surface' : 'text-dark-on-surface-muted hover:text-dark-on-surface',
          )}
        >
          {l.label}
        </button>
      ))}
    </div>
  );
}

const STATUS_TEXT: Record<CallStatus, string> = {
  idle: 'Ready',
  connecting: 'Connecting…',
  listening: 'Listening…',
  thinking: 'Thinking…',
  speaking: 'Speaking…',
  ended: 'Call ended',
};

export function CallStatusPill({ status }: { status: CallStatus }) {
  const tone =
    status === 'listening' ? 'text-amber' : status === 'speaking' ? 'text-on-status-track-dark-bg' : status === 'thinking' ? 'text-on-status-watch-dark-bg' : 'text-dark-on-surface-muted';
  const dot = status === 'listening' ? 'bg-amber animate-pulse' : status === 'speaking' ? 'bg-status-track' : status === 'thinking' ? 'bg-status-watch' : 'bg-dark-on-surface-muted';
  return (
    <span role="status" aria-live="polite" className={cn('flex items-center gap-xs text-label-lg', tone)}>
      <span className={cn('w-2 h-2 rounded-full', dot)} aria-hidden="true" />
      {STATUS_TEXT[status]}
    </span>
  );
}

/** Live transcript; newest at the bottom, auto-scrolled. */
export function Transcript({ lines, agentLabel = 'KaryaAI', userLabel = 'You', bubbles = false }: { lines: TranscriptLine[]; agentLabel?: string; userLabel?: string; bubbles?: boolean }) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [lines]);
  if (lines.length === 0) return null;
  return (
    <div className={cn('flex flex-col overflow-y-auto', bubbles ? 'gap-md max-h-[46vh]' : 'gap-sm max-h-48')} aria-label="Live transcript" aria-live="polite">
      {lines.slice(-12).map((l) =>
        bubbles ? (
          <div key={l.id} className={cn('border border-dark-outline rounded-md p-md flex flex-col gap-xs', l.speaker === 'agent' ? 'bg-dark-surface-container' : 'bg-dark-surface-container-high')}>
            <span className={cn('text-label-sm uppercase', l.speaker === 'agent' ? 'text-amber' : 'text-dark-on-surface-muted')}>{l.speaker === 'agent' ? agentLabel : userLabel}</span>
            <p className={cn('text-body-md text-pretty', !l.final && 'opacity-70')}>“{l.text}”</p>
          </div>
        ) : (
          <p key={l.id} className={cn('text-body-lg text-pretty', l.speaker === 'agent' ? 'text-dark-on-surface-muted' : 'text-dark-on-surface', !l.final && 'opacity-70')}>
            <span className="sr-only">{l.speaker === 'agent' ? agentLabel : userLabel}: </span>
            {l.speaker === 'agent' ? <Icon name="smart_toy" className="text-title-md mr-xs text-amber" /> : null}“{l.text}”
          </p>
        ),
      )}
      <div ref={end} />
    </div>
  );
}

export function ConfirmCard({ children, tone = 'ok' }: { children: React.ReactNode; tone?: 'ok' | 'risk' }) {
  return (
    <div className={cn('p-sm rounded-md border flex items-center gap-sm', tone === 'ok' ? 'bg-status-track-dark-bg border-status-track text-on-status-track-dark-bg' : 'bg-status-risk-dark-bg border-status-risk text-on-status-risk-dark-bg')}>
      <Icon name={tone === 'ok' ? 'check_circle' : 'report'} className="text-title-md shrink-0" />
      <span className="text-label-lg tabular-nums">{children}</span>
    </div>
  );
}
