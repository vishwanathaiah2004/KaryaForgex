import { env } from './env.js';

/** Demo clock. If DEMO_NOW is set the clock is frozen at that instant (deterministic demo + tests). */
export function now(): Date {
  const fixed = env().DEMO_NOW;
  return fixed ? new Date(fixed) : new Date();
}
