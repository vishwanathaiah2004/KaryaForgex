import { cn } from '@/lib/utils';
import type { HTMLAttributes } from 'react';

export function Card({ className, ...props }: HTMLAttributes<HTMLElement>) {
  return <section className={cn('bg-light-surface-container border border-light-outline rounded-md', className)} {...props} />;
}
export function CardHeader({ title, aside, className }: { title: string; aside?: React.ReactNode; className?: string }) {
  return (
    <div className={cn('flex items-center justify-between', className)}>
      <h2 className="text-title-md text-light-on-surface">{title}</h2>
      {aside ? <span className="text-body-sm text-light-on-surface-muted tabular-nums">{aside}</span> : null}
    </div>
  );
}
