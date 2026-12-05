/** Call records: creation, TTL, token re-derivation. */
import { randomUUID } from 'node:crypto';
import { db } from './db.js';
import { env } from './env.js';
import { now } from './clock.js';
import { sha256, signCallToken, type Role } from './security.js';

export const PERSON_FOR_ROLE: Record<Role, string> = { supervisor: 'p-ravi', owner: 'p-prakash' };

export function ttlMs(): number {
  return env().CALL_TTL_MINUTES * 60_000;
}

/** Creates a call row; returns the id and its signed tool token. Uses real wall time for expiry. */
export function createCall(role: Role, language: 'en' | 'kn' | 'hi' = 'en') {
  const callId = randomUUID();
  const createdMs = Date.now();
  const token = signCallToken(callId, role, createdMs + ttlMs());
  db().q.insertCall.run({ id: callId, role, person_id: PERSON_FOR_ROLE[role], language, token_hash: sha256(token), started_at: now().toISOString(), created_ms: createdMs });
  return { callId, token };
}

/** Returns the call if it exists and is younger than the TTL. */
export function activeCall(callId: string) {
  const c = db().q.call.get(callId);
  if (!c) return undefined;
  if (Date.now() - c.created_ms > ttlMs()) return undefined;
  return c;
}

/** The token is deterministic from (callId, role, expiry), so the webhook can re-issue it without storing it. */
export function tokenFor(call: { id: string; role: Role; created_ms: number }): string {
  return signCallToken(call.id, call.role, call.created_ms + ttlMs());
}
