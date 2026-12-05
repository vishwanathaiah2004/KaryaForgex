/** zod schemas for every body/param. IDs are normalised, then checked against the seeded allowlists. */
import { z } from 'zod';
import type { Request, Response } from 'express';
import { MACHINE_IDS } from './seed.js';
import { db } from './db.js';
import { now } from './clock.js';
import { ist } from './worktime.js';

export const orderIds = (): string[] => db().q.orderIds.all().map((r) => r.id);

/** "#482", "order 482", " 482 " -> "482" */
export const OrderId = z.preprocess(
  (v) => (typeof v === 'number' ? String(v) : typeof v === 'string' ? v.replace(/\D/g, '') : v),
  z.string().regex(/^\d{1,6}$/).refine((id) => Boolean(db().q.order.get(id)), 'unknown order'),
);
/** "M-02", "m2", "machine 2", "2" -> "M-02" */
export const MachineId = z.preprocess((v) => {
  const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v : '';
  const n = s.match(/\d+/)?.[0];
  return n ? `M-${n.padStart(2, '0').slice(-2)}` : v;
}, z.enum(MACHINE_IDS as unknown as [string, ...string[]]));

export const CallId = z.string().uuid();
export const Qty = z.coerce.number().int().min(0).max(100_000);
const ShortText = (max: number) => z.string().trim().min(1).max(max);

export const LogProgressBody = z.object({
  order_id: OrderId,
  qty_done_total: Qty,
  note: z.string().trim().max(300).optional(),
});
export const ReportIssueBody = z.object({
  machine_id: MachineId,
  description: ShortText(300),
  severity: z.preprocess((v) => (typeof v === 'string' ? v.toLowerCase().trim() : v), z.enum(['low', 'medium', 'high'])),
  order_id: OrderId.optional(),
});
/** "Over time", "OT", "move", "split", "tell buyer" -> enum values. */
function normalizeAction(v: unknown): unknown {
  if (typeof v !== 'string') return v;
  const s = v.toLowerCase().replace(/[^a-z]/g, '');
  if (s === 'ot' || s.startsWith('overtime')) return 'overtime';
  if (s.startsWith('move')) return 'move_machine';
  if (s.startsWith('split')) return 'split_batch';
  if (s.startsWith('notify') || s.startsWith('tellbuyer') || s.startsWith('informbuyer')) return 'notify_buyer';
  return v;
}
export const ApproveActionBody = z.object({
  order_id: OrderId,
  action: z.preprocess(normalizeAction, z.enum(['overtime', 'move_machine', 'split_batch', 'notify_buyer'])),
});
export const LANGUAGES = ['en', 'kn', 'hi'] as const;
export type Language = (typeof LANGUAGES)[number];
export const StartCallBody = z.object({ role: z.enum(['supervisor', 'owner']), language: z.enum(LANGUAGES).default('en') });

export const AskFactoryBody = z.object({ question: z.string().trim().min(2).max(200) });

/** create_order: new id (not existing), bounded fields, due date strictly in the future. Date-only -> 17:00 IST. */
export const CreateOrderBody = z.object({
  order_id: z.preprocess((v) => (typeof v === 'number' ? String(v) : typeof v === 'string' ? v.replace(/\D/g, '') : v),
    z.string().regex(/^\d{3,6}$/, 'order id must be 3-6 digits').refine((id) => !db().q.order.get(id), 'duplicate order')),
  buyer: z.string().trim().min(2).max(80),
  part: z.string().trim().min(2).max(80),
  qty_total: z.coerce.number().int().min(1).max(100_000),
  due_date: z.string().trim().max(40).transform((s, c) => {
    const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? ist(`${s}T17:00`) : new Date(s);
    if (Number.isNaN(d.getTime())) { c.addIssue({ code: 'custom', message: 'bad date' }); return z.NEVER; }
    if (d.getTime() <= now().getTime()) { c.addIssue({ code: 'custom', message: 'past date' }); return z.NEVER; }
    if (new Date(d.getTime() + 330 * 60_000).getUTCDay() === 0) { c.addIssue({ code: 'custom', message: 'sunday' }); return z.NEVER; }
    if (d.getTime() - now().getTime() > 365 * 86_400_000) { c.addIssue({ code: 'custom', message: 'too far' }); return z.NEVER; }
    return d.toISOString();
  }),
  machine_id: MachineId,
});

export const TranscriptBody = z.object({
  speaker: z.enum(['agent', 'user']),
  text: ShortText(2000),
  segment_id: z.string().trim().min(1).max(128).optional(),
  final: z.boolean().optional(),
});
export const WebhookBody = z.object({
  room_name: z.string().max(200).optional(),
  metadata: z.preprocess(
    (v) => {
      if (typeof v !== 'string') return v;
      try {
        return JSON.parse(v);
      } catch {
        return v;
      }
    },
    z.object({ callId: CallId, role: z.enum(['supervisor', 'owner']).optional(), personId: z.string().max(64).optional() }).passthrough(),
  ),
}).passthrough();

/**
 * Tool arguments may arrive as the raw JSON body or wrapped ({arguments|args|parameters}), possibly as a JSON string.
 * Merge query + path params + body so GET and POST tools behave the same.
 */
export function toolArgs(req: Request): Record<string, unknown> {
  let body: unknown = req.body ?? {};
  for (const key of ['arguments', 'args', 'parameters']) {
    const inner = (body as Record<string, unknown>)?.[key];
    if (inner && typeof inner === 'object') body = inner;
    else if (typeof inner === 'string') {
      try {
        body = JSON.parse(inner);
      } catch {
        /* keep */
      }
    }
  }
  return { ...(req.query as Record<string, unknown>), ...(typeof body === 'object' && body ? body : {}), ...req.params };
}

/** 422 with a speakable message built from the first issue. */
export function reject422(res: Response, err: z.ZodError) {
  const first = err.issues[0];
  const field = String(first?.path[0] ?? 'input');
  if (first?.message === 'duplicate order') return res.status(422).json({ ok: false, say: 'That order number already exists. Please use a new number.', field });
  const say =
    field === 'order_id' ? `I don't know that order number. Valid orders are ${orderIds().join(', ')}.`
    : field === 'machine_id' ? `I don't know that machine. Valid machines are ${MACHINE_IDS.join(', ')}.`
    : field === 'qty_done_total' ? 'Please tell me the total pieces done as a whole number.'
    : field === 'action' ? 'The options are overtime, move machine, split batch or notify buyer.'
    : field === 'due_date' ? (first?.message === 'past date' ? 'That due date is in the past. Please give a future date.' : first?.message === 'sunday' ? 'That is a Sunday, the factory is closed. Please pick another day.' : 'Please give the due date, for example 10 December.')
    : field === 'qty_total' ? 'Please give the quantity as a whole number.'
    : `Please check the ${field.replace(/_/g, ' ')}.`;
  return res.status(422).json({ ok: false, say, field });
}
