'use client';
/**
 * Live factory state: GET /api/state, then SSE from /api/stream. Uses fetch streaming (not EventSource)
 * so the x-demo-pin header can be sent. Reconnects with backoff.
 */
import { useEffect, useRef, useState } from 'react';
import { getPin } from './api';
import type { FactoryState } from './types';

export type StreamEvent = { type: string; data: unknown };
export type Connection = 'connecting' | 'live' | 'offline' | 'unauthorized';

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
    let attempt = 0;

    async function run() {
      while (!stopped) {
        ctrl = new AbortController();
        try {
          const res = await fetch('/api/stream', { headers: { 'x-demo-pin': getPin() ?? '' }, signal: ctrl.signal, cache: 'no-store' });
          if (res.status === 401) {
            setConnection('unauthorized');
            return;
          }
          if (!res.ok || !res.body) throw new Error(`stream ${res.status}`);
          setConnection('live');
          attempt = 0;
          const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
          let buf = '';
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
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
              const parsed = JSON.parse(data) as unknown;
              if (type === 'state') setState(parsed as FactoryState);
              handler.current?.({ type, data: parsed });
            }
          }
        } catch {
          if (stopped) return;
        }
        if (stopped) return;
        setConnection('offline');
        attempt++;
        await new Promise((r) => setTimeout(r, Math.min(8000, 500 * 2 ** attempt)));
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
