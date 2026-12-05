/** Hey Koala webhooks: agent config (/hk/webhook) and call events (/hk/events). Both need ?k=WEBHOOK_SECRET. */
import { Router } from 'express';
import { db } from '../db.js';
import { requireWebhookSecret } from '../security.js';
import { WebhookBody } from '../validation.js';
import { activeCall, tokenFor } from '../calls.js';
import { buildAgentConfig } from '../heykoala.js';
import { endCallOnce } from './calls.js';
import { log } from '../log.js';

export const SUPERVISOR_GREETING = 'Namaskara! Which order are you updating?';
export const OWNER_NO_ALERT = 'Namaskara sir. All orders are on track right now. Anything you want to check?';

export function webhookRouter() {
  const r = Router();
  r.use(requireWebhookSecret);

  r.post('/webhook', (req, res) => {
    const parsed = WebhookBody.safeParse(req.body);
    if (!parsed.success) {
      log.warn('hk_webhook_rejected', { reason: 'bad_body' });
      return res.status(422).json({ allow: false });
    }
    const callId = parsed.data.metadata.callId;
    const call = activeCall(callId);
    if (!call || call.ended_at) {
      log.warn('hk_webhook_rejected', { callId, reason: call ? 'ended' : 'unknown_or_expired' });
      return res.status(404).json({ allow: false });
    }
    if (parsed.data.room_name && !call.room_name) db().q.setCallRoom.run(parsed.data.room_name, call.id);
    const { q } = db();
    const person = q.person.get(call.person_id);
    const firstMessage = call.role === 'supervisor' ? SUPERVISOR_GREETING : (q.latestOpenAlert.get()?.spoken_brief ?? OWNER_NO_ALERT);
    const config = buildAgentConfig({
      role: call.role,
      callToken: tokenFor(call),
      personName: person?.name ?? '',
      orders: q.orders.all(),
      machines: q.machines.all(),
      firstMessage,
    });
    log.info('hk_webhook_config', { callId, role: call.role });
    res.json(config);
  });

  r.post('/events', (req, res) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const event = String(b.event ?? b.type ?? b.call_event ?? b.event_type ?? 'unknown').slice(0, 40);
    const room = b.room_name ?? (b.room as Record<string, unknown> | undefined)?.name;
    const meta = b.metadata as Record<string, unknown> | undefined;
    const call =
      (typeof meta?.callId === 'string' ? db().q.call.get(meta.callId) : undefined) ??
      (typeof room === 'string' ? db().q.callByRoom.get(room) : undefined);
    log.info('hk_event', { event, callId: call?.id ?? null });
    if (call && event === 'room_finished') endCallOnce(call.id, call.ended_at);
    res.json({ ok: true });
  });
  return r;
}
