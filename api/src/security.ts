/**
 * PRD section 11: webhook secret, per-call HMAC tool tokens bound to role, demo PIN.
 */
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { env } from './env.js';
import { db } from './db.js';
import { log } from './log.js';

export type Role = 'supervisor' | 'owner';

/** Constant-time string compare (hash both sides so lengths always match). */
export function safeEqual(a: string, b: string): boolean {
  const ha = createHash('sha256').update(a).digest();
  const hb = createHash('sha256').update(b).digest();
  return timingSafeEqual(ha, hb) && a.length === b.length;
}

export function sha256(s: string): string {
  return createHash('sha256').update(s).digest('hex');
}

function mac(payload: string): string {
  return createHmac('sha256', env().TOOL_SIGNING_SECRET).update(payload).digest('base64url');
}

/** x-call-token = `${callId}.${role}.${expiryMs}.${HMAC-SHA256(callId.role.expiry)}` */
export function signCallToken(callId: string, role: Role, expiresAtMs: number): string {
  const payload = `${callId}.${role}.${expiresAtMs}`;
  return `${payload}.${mac(payload)}`;
}

export type TokenCheck = { ok: true; callId: string; role: Role; exp: number } | { ok: false };

export function verifyCallToken(token: string, nowMs = Date.now()): TokenCheck {
  const parts = token.split('.');
  if (parts.length !== 4) return { ok: false };
  const [callId, role, expStr, sig] = parts as [string, string, string, string];
  if (role !== 'supervisor' && role !== 'owner') return { ok: false };
  if (!/^\d{13}$/.test(expStr)) return { ok: false };
  if (!safeEqual(sig, mac(`${callId}.${role}.${expStr}`))) return { ok: false };
  const exp = Number(expStr);
  if (exp < nowMs) return { ok: false };
  return { ok: true, callId, role, exp };
}

/** /tools/* guard: 401 for missing/invalid/expired/unknown-call tokens, 403 for the wrong role. */
export function requireCallToken(role: Role) {
  return (req: Request, res: Response, next: NextFunction) => {
    const header = req.get('x-call-token');
    const check = header ? verifyCallToken(header) : { ok: false as const };
    if (!check.ok) return res.status(401).json({ ok: false, say: 'This call is not authorised. Please start a new call.' });
    const call = db().q.call.get(check.callId);
    if (!call || !safeEqual(call.token_hash, sha256(header!)) || call.role !== check.role) {
      return res.status(401).json({ ok: false, say: 'This call is not authorised. Please start a new call.' });
    }
    if (check.role !== role) {
      log.warn('tool_wrong_role', { callId: check.callId, path: req.path });
      return res.status(403).json({ ok: false, say: 'That action is not available on this call.' });
    }
    res.locals.call = call;
    next();
  };
}

/** /hk/* guard: ?k=WEBHOOK_SECRET, timing-safe. */
export function requireWebhookSecret(req: Request, res: Response, next: NextFunction) {
  const k = typeof req.query.k === 'string' ? req.query.k : '';
  if (!k || !safeEqual(k, env().WEBHOOK_SECRET)) {
    log.warn('webhook_bad_secret', { path: req.path });
    return res.status(401).json({ allow: false });
  }
  next();
}

/** Dashboard + call-start guard: x-demo-pin header (a simple shared PIN; fine for a demo, not real auth). */
export function requireDemoPin(req: Request, res: Response, next: NextFunction) {
  const pin = req.get('x-demo-pin') ?? '';
  if (!pin || !safeEqual(pin, env().DEMO_PIN)) return res.status(401).json({ ok: false, say: 'Wrong or missing demo PIN.' });
  next();
}
