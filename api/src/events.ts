/** Server-sent events hub. Subscribers are SSE responses (or functions in tests). */
import type { Response } from 'express';

export type HubEvent = { type: string; data: unknown };
type Listener = (e: HubEvent) => void;

const listeners = new Set<Listener>();
let seq = 0;

export function publish(type: string, data: unknown): void {
  const e = { type, data };
  for (const l of listeners) {
    try {
      l(e);
    } catch {
      /* a broken subscriber must not break publishers */
    }
  }
}

export function subscribe(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function subscriberCount(): number {
  return listeners.size;
}

/** Attach an SSE response: headers, heartbeat, cleanup. */
export function attachSse(res: Response, initial?: HubEvent): void {
  res.status(200).set({
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  });
  res.flushHeaders();
  const write = (e: HubEvent) => res.write(`id: ${++seq}\nevent: ${e.type}\ndata: ${JSON.stringify(e.data)}\n\n`);
  if (initial) write(initial);
  const off = subscribe(write);
  const beat = setInterval(() => res.write(': ping\n\n'), 15_000);
  res.on('close', () => {
    clearInterval(beat);
    off();
  });
}
