/** zod schemas for every body/param. IDs are normalised, then checked against the seeded allowlists. */
import { z } from 'zod';
import type { Request, Response } from 'express';
import { ORDER_IDS, MACHINE_IDS } from './seed.js';

/** "#482", "order 482", " 482 " -> "482" */
export const OrderId = z.preprocess(
  (v) => (typeof v === 'number' ? String(v) : typeof v === 'string' ? v.replace(/\D/g, '') : v),
  z.enum(ORDER_IDS as unknown as [string, ...string[]]),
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
export const ApproveActionBody = z.object({
  order_id: OrderId,
  action: z.preprocess((v) => (typeof v === 'string' ? v.toLowerCase().trim().replace(/[\s-]+/g, '_') : v), z.enum(['overtime', 'move_machine', 'split_batch', 'notify_buyer'])),
});
export const StartCallBody = z.object({ role: z.enum(['supervisor', 'owner']) });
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
  const say =
    field === 'order_id' ? `I don't know that order number. Valid orders are ${ORDER_IDS.join(', ')}.`
    : field === 'machine_id' ? `I don't know that machine. Valid machines are ${MACHINE_IDS.join(', ')}.`
    : field === 'qty_done_total' ? 'Please tell me the total pieces done as a whole number.'
    : field === 'action' ? 'The options are overtime, move machine, split batch or notify buyer.'
    : `Please check the ${field.replace(/_/g, ' ')}.`;
  return res.status(422).json({ ok: false, say, field });
}
