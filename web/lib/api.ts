'use client';
/** Browser → API (same origin, proxied by Next). Only the demo PIN and the Hey Koala call token live here. */
import type { Language } from './types';

const PIN_KEY = 'karyaai.pin';

export function getPin(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(PIN_KEY);
}
export function setPin(pin: string) {
  window.localStorage.setItem(PIN_KEY, pin);
}
export function clearPin() {
  window.localStorage.removeItem(PIN_KEY);
}

export class ApiError extends Error {
  constructor(public status: number, public say: string) {
    super(say);
  }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { 'content-type': 'application/json', 'x-demo-pin': getPin() ?? '', ...(init.headers ?? {}) },
    cache: 'no-store',
  });
  const body = (await res.json().catch(() => ({}))) as { say?: string };
  if (!res.ok) {
    if (res.status === 401) clearPin();
    throw new ApiError(res.status, body.say ?? `Request failed (${res.status})`);
  }
  return body as T;
}

export const startCallApi = (role: 'supervisor' | 'owner', language: Language) =>
  api<{ token: string; room_name: string; callId: string }>('/api/calls/start', { method: 'POST', body: JSON.stringify({ role, language }) });

export const postTranscript = (callId: string, line: { speaker: 'agent' | 'user'; text: string; segment_id: string; final: boolean }) =>
  api(`/api/calls/${callId}/transcript`, { method: 'POST', body: JSON.stringify(line) }).catch(() => undefined);

export const endCallApi = (callId: string) => api(`/api/calls/${callId}/end`, { method: 'POST' }).catch(() => undefined);
