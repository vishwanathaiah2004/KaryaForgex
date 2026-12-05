import { cva, type VariantProps } from 'class-variance-authority';
import type { ButtonHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

/** shadcn-style button with the KaryaAI variants from the Stitch designs. */
export const buttonVariants = cva(
  'inline-flex items-center justify-center gap-sm rounded-md text-label-lg transition-[opacity,background-color,border-color] duration-100 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber disabled:opacity-50 disabled:pointer-events-none cursor-pointer',
  {
    variants: {
      variant: {
        primary: 'bg-amber text-on-amber hover:opacity-90',
        secondary: 'bg-light-surface-container text-light-on-surface border border-light-outline hover:bg-light-surface-container-high',
        ghost: 'text-light-on-surface-muted hover:text-light-on-surface',
        darkSecondary: 'bg-dark-surface-container-high text-dark-on-surface border border-dark-outline hover:border-status-risk',
        success: 'bg-status-track text-on-status-track hover:opacity-90',
        danger: 'bg-status-risk text-on-status-risk hover:opacity-90',
      },
      size: { sm: 'px-md py-sm', md: 'px-md py-sm w-full', lg: 'w-full py-lg px-xl text-title-lg', icon: 'p-sm' },
    },
    defaultVariants: { variant: 'primary', size: 'sm' },
  },
);

export function Button({ className, variant, size, type = 'button', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof buttonVariants>) {
  return <button type={type} className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}
