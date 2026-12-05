import { cva } from 'class-variance-authority';
import { cn } from '@/lib/utils';
import type { Status } from '@/lib/types';

export const STATUS_LABEL: Record<Status, string> = { red: 'AT RISK', amber: 'WATCH', green: 'ON TRACK' };

const status = cva('inline-flex items-center px-sm py-xs rounded-full text-label-sm uppercase whitespace-nowrap transition-colors duration-300', {
  variants: {
    tone: { light: '', dark: 'border' },
    status: { red: '', amber: '', green: '' },
  },
  compoundVariants: [
    { tone: 'light', status: 'red', className: 'bg-status-risk text-on-status-risk' },
    { tone: 'light', status: 'amber', className: 'bg-status-watch-bg text-on-status-watch-bg border border-status-watch' },
    { tone: 'light', status: 'green', className: 'bg-status-track-bg text-on-status-track-bg border border-status-track' },
    { tone: 'dark', status: 'red', className: 'bg-status-risk-dark-bg text-on-status-risk-dark-bg border-status-risk' },
    { tone: 'dark', status: 'amber', className: 'bg-status-watch-dark-bg text-on-status-watch-dark-bg border-status-watch' },
    { tone: 'dark', status: 'green', className: 'bg-status-track-dark-bg text-on-status-track-dark-bg border-status-track' },
  ],
});

/** Status is always colour + text. */
export function StatusBadge({ value, tone = 'light', className }: { value: Status; tone?: 'light' | 'dark'; className?: string }) {
  return <span className={cn(status({ tone, status: value }), className)}>{STATUS_LABEL[value]}</span>;
}

export function Chip({ children, className }: { children: React.ReactNode; className?: string }) {
  return <span className={cn('px-xs py-xs rounded-sm text-label-sm', className)}>{children}</span>;
}
