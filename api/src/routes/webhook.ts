/** Hey Koala webhooks: agent config (/hk/webhook) and call events (/hk/events). Both need ?k=WEBHOOK_SECRET. */
import { Router } from 'express';
import { db } from '../db.js';
import { requireWebhookSecret } from '../security.js';
import { WebhookBody } from '../validation.js';
import { activeCall, tokenFor } from '../calls.js';
import { buildAgentConfig, redactConfig, SUPERVISOR_GREETING, OWNER_GREETING_PREFIX, OWNER_NO_ALERT } from '../heykoala.js';
import { env } from '../env.js';
import { setLastConfig } from '../debug.js';
import { ownerBrief } from '../reasoning.js';
import { endCallOnce } from './calls.js';
import { log } from '../log.js';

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
    const lang = call.language;
    const brief = ownerBrief(q.openAlerts.all());
    const firstMessage = call.role === 'supervisor' ? SUPERVISOR_GREETING[lang] : brief ? OWNER_GREETING_PREFIX[lang] + brief : OWNER_NO_ALERT[lang];
    res.locals.callId = call.id;
    const config = buildAgentConfig({
      role: call.role,
      language: lang,
      callToken: tokenFor(call),
      personName: person?.name ?? '',
      orders: q.orders.all(),
      machines: q.machines.all(),
      firstMessage,
    });
    log.info('hk_webhook_config', { callId, role: call.role, language: lang });
    if (env().DEBUG_VOICE) {
      // Tool names, methods and URLs only: no headers, tokens or prompt text.
      log.info('hk_tools_debug', { callId, tools: config.tools.map((t) => `${t.method} ${t.name} ${t.url} [${t.parameters.map((x) => `${x.name}:${x.location}`).join(',')}]`).join(' | ') });
      setLastConfig({ callId, role: call.role, language: lang, at: new Date().toISOString(), config: redactConfig(config) });
    }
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
    res.locals.callId = call?.id;
    res.locals.event = event;
    log.info('hk_event', { event, callId: call?.id ?? null });
    if (call && event === 'room_finished') endCallOnce(call.id, call.ended_at);
    res.json({ ok: true });
  });
  return r;
}
