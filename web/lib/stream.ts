'use client';
/**
 * Live factory state.
 * 1. GET /api/state right away (works through any proxy).
 * 2. SSE from /api/stream via fetch streaming (so x-demo-pin can be sent). The server sends the state
 *    immediately on connect; if nothing arrives within FIRST_EVENT_MS the stream is being buffered
 *    (cloudflared quick tunnels do not support SSE), so switch to polling /api/state every POLL_MS.
 *    In polling mode, newly opened alerts are still emitted as 'alert' events (owner phone rings/vibrates).
 */
import { useEffect, useRef, useState } from 'react';
import { getPin } from './api';
import type { FactoryState } from './types';

export type StreamEvent = { type: string; data: unknown };
export type Connection = 'connecting' | 'live' | 'offline' | 'unauthorized';

const FIRST_EVENT_MS = 5000;
const POLL_MS = 2000;

class Unauthorized extends Error {}

async function fetchState(signal?: AbortSignal): Promise<FactoryState> {
  const res = await fetch('/api/state', { headers: { 'x-demo-pin': getPin() ?? '' }, cache: 'no-store', signal });
  if (res.status === 401) throw new Unauthorized();
  if (!res.ok) throw new Error(`state ${res.status}`);
  return (await res.json()) as FactoryState;
}

export function useFactoryStream(onEvent?: (e: StreamEvent) => void) {
  const [state, setState] = useState<FactoryState | null>(null);
  const [connection, setConnection] = useState<Connection>('connecting');
  const handler = useRef(onEvent);
  useEffect(() => {
    handler.current = onEvent;
  });

  useEffect(() => {
    let stopped = false;
    let ctrl: AbortController | null = null;
    let knownAlerts: Set<number> | null = null;

    /** Polling mode: emit 'alert' for alerts that were not open before, then 'state'. */
    const applyPolled = (s: FactoryState) => {
      const ids = new Set(s.alerts.map((a) => a.id));
      if (knownAlerts) for (const a of s.alerts) if (!knownAlerts.has(a.id)) handler.current?.({ type: 'alert', data: a });
      knownAlerts = ids;
      setState(s);
      handler.current?.({ type: 'state', data: s });
    };

    async function poll() {
      while (!stopped) {
        try {
          applyPolled(await fetchState());
          setConnection('live');
        } catch (e) {
          if (e instanceof Unauthorized) return setConnection('unauthorized');
          setConnection('offline');
        }
        await new Promise((r) => setTimeout(r, POLL_MS));
      }
    }

    /** Returns 'buffered' if no event arrived in time (switch to polling), 'closed' to reconnect. */
    async function streamOnce(): Promise<'buffered' | 'closed' | 'unauthorized'> {
      ctrl = new AbortController();
      let gotEvent = false;
      const watchdog = setTimeout(() => {
        if (!gotEvent) ctrl?.abort();
      }, FIRST_EVENT_MS);
      try {
        const res = await fetch('/api/stream', { headers: { 'x-demo-pin': getPin() ?? '' }, signal: ctrl.signal, cache: 'no-store' });
        if (res.status === 401) return 'unauthorized';
        if (!res.ok || !res.body) return 'closed';
        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
        let buf = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) return 'closed';
          buf += value;
          let idx: number;
          while ((idx = buf.indexOf('\n\n')) >= 0) {
            const chunk = buf.slice(0, idx);
            buf = buf.slice(idx + 2);
            let type = 'message';
            let data = '';
            for (const line of chunk.split('\n')) {
              if (line.startsWith('event: ')) type = line.slice(7);
              else if (line.startsWith('data: ')) data += line.slice(6);
            }
            if (!data) continue;
            gotEvent = true;
            setConnection('live');
            const parsed = JSON.parse(data) as unknown;
            if (type === 'state') setState(parsed as FactoryState);
            handler.current?.({ type, data: parsed });
          }
        }
      } catch {
        return gotEvent ? 'closed' : 'buffered';
      } finally {
        clearTimeout(watchdog);
      }
    }

    async function run() {
      // 1. Immediate snapshot, so the page never waits on the stream.
      try {
        const s = await fetchState();
        if (stopped) return;
        knownAlerts = new Set(s.alerts.map((a) => a.id));
        setState(s);
      } catch (e) {
        if (e instanceof Unauthorized) return setConnection('unauthorized');
      }
      // 2. Live stream; fall back to polling when it is buffered.
      let attempt = 0;
      while (!stopped) {
        const r = await streamOnce();
        if (stopped) return;
        if (r === 'unauthorized') return setConnection('unauthorized');
        if (r === 'buffered') return poll();
        setConnection('offline');
        attempt++;
        await new Promise((res) => setTimeout(res, Math.min(8000, 500 * 2 ** attempt)));
      }
    }
    void run();
    return () => {
      stopped = true;
      ctrl?.abort();
    };
  }, []);

  return { state, connection };
}
