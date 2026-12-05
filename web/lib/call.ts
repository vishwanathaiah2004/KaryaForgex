'use client';
/**
 * Wraps @heykoalaai/client: one HeyKoalaCall per component, status + transcript events, and
 * final transcript lines POSTed to the API (used for the voice feed quote and the LLM call summary).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { HeyKoalaCall, type CallStatus } from '@heykoalaai/client';
import { endCallApi, postTranscript, startCallApi, ApiError } from './api';
import type { Language, TranscriptLine } from './types';

export function useVoiceCall(role: 'supervisor' | 'owner') {
  const [call] = useState(() => new HeyKoalaCall());
  const [status, setStatus] = useState<CallStatus>('idle');
  const [muted, setMuted] = useState(false);
  const [lines, setLines] = useState<TranscriptLine[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [callId, setCallId] = useState<string | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const idRef = useRef<string | null>(null);

  useEffect(() => {
    const offs = [
      call.on('status', setStatus),
      call.on('muted', setMuted),
      call.on('error', (e) => setError(e.code === 'microphone_failed' ? 'Microphone permission is needed for the call.' : e.message)),
      call.on('transcript', (t) => {
        setLines((prev) => {
          const i = prev.findIndex((l) => l.id === t.id);
          const line = { id: t.id, speaker: t.speaker, text: t.text, final: t.final };
          if (i === -1) return [...prev, line];
          const next = prev.slice();
          next[i] = line;
          return next;
        });
        if (t.final && idRef.current && t.text.trim()) {
          void postTranscript(idRef.current, { speaker: t.speaker, text: t.text.trim().slice(0, 2000), segment_id: t.id.slice(0, 128), final: true });
        }
      }),
      call.on('ended', () => {
        if (idRef.current) void endCallApi(idRef.current);
      }),
    ];
    return () => {
      offs.forEach((off) => off());
      void call.end();
    };
  }, [call]);

  const start = useCallback(
    async (language: Language) => {
      setError(null);
      setLines([]);
      try {
        await call.start({
          getToken: async () => {
            const r = await startCallApi(role, language);
            idRef.current = r.callId;
            setCallId(r.callId);
            setStartedAt(Date.now());
            return r.token;
          },
        });
      } catch (e) {
        if (e instanceof ApiError) setError(e.say);
        else if (!error) setError((e as Error).message || 'Could not start the call.');
      }
    },
    [call, role, error],
  );

  const end = useCallback(async () => {
    await call.end();
    if (idRef.current) void endCallApi(idRef.current);
  }, [call]);

  return { status, muted, lines, error, callId, startedAt, start, end, toggleMute: () => call.toggleMute() };
}

export const ACTIVE: CallStatus[] = ['connecting', 'listening', 'thinking', 'speaking'];
