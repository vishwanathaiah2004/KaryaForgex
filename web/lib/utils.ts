import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

/**
 * tailwind-merge must know the design-system type scale (globals.css @theme --text-*); otherwise it treats
 * `text-label-sm` as a colour and drops it when a colour class such as `text-on-status-risk` follows.
 */
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: [
        'display-lg', 'display-lg-mobile', 'headline-lg', 'headline-lg-mobile', 'headline-md',
        'title-lg', 'title-md', 'body-lg', 'body-md', 'body-sm', 'label-lg', 'label-sm',
      ],
      spacing: ['xs', 'sm', 'md', 'lg', 'xl', '2xl', '3xl'],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
