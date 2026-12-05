/** Browser-facing call routes. All require x-demo-pin. The browser only ever receives the Hey Koala call token. */
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { db } from '../db.js';
import { now } from '../clock.js';
import { requireDemoPin } from '../security.js';
import { CallId, StartCallBody, TranscriptBody } from '../validation.js';
import { createCall } from '../calls.js';
import { HeyKoalaError, type StartWebCall } from '../heykoala.js';
import { hooks } from '../service.js';
import { publish } from '../events.js';
import { log } from '../log.js';

export function callsRouter(startWebCall: StartWebCall) {
  const r = Router();
  const startLimit = rateLimit({ windowMs: 60_000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false, message: { ok: false, say: 'Too many calls started. Wait a minute.' } });

  r.post('/start', startLimit, requireDemoPin, async (req, res) => {
    const parsed = StartCallBody.safeParse(req.body);
    if (!parsed.success) return res.status(422).json({ ok: false, say: 'Role must be supervisor or owner.' });
    const { role, language } = parsed.data;
    const { callId } = createCall(role, language);
    const person = db().q.person.get(role === 'owner' ? 'p-prakash' : 'p-ravi')!;
    try {
      const { token, room_name } = await startWebCall({ callId, role, personId: person.id, personName: person.name, language });
      db().q.setCallRoom.run(room_name, callId);
      log.info('call_started', { callId, role, language });
      res.json({ token, room_name, callId });
    } catch (err) {
      const status = err instanceof HeyKoalaError ? err.status : 0;
      log.error('call_start_failed', { callId, role, upstreamStatus: status });
      db().q.endCall.run(now().toISOString(), callId);
      res.status(status === 503 ? 503 : 502).json({ ok: false, say: status === 503 ? 'Voice is not configured on the server.' : 'Could not reach the voice service. Try again.' });
    }
  });

  r.post('/:id/transcript', requireDemoPin, (req, res) => {
    const id = CallId.safeParse(req.params.id);
    const body = TranscriptBody.safeParse(req.body);
    if (!id.success || !body.success) return res.status(422).json({ ok: false, say: 'Invalid transcript line.' });
    const call = db().q.call.get(id.data);
    if (!call) return res.status(404).json({ ok: false, say: 'Unknown call.' });
    if (body.data.final === false) return res.json({ ok: true, stored: false });
    db().q.upsertTranscript.run({ call_id: call.id, speaker: body.data.speaker, text: body.data.text, at: now().toISOString(), segment_id: body.data.segment_id ?? null });
    publish('transcript', { call_id: call.id, role: call.role, speaker: body.data.speaker, text: body.data.text });
    res.json({ ok: true, stored: true });
  });

  r.post('/:id/end', requireDemoPin, (req, res) => {
    const id = CallId.safeParse(req.params.id);
    if (!id.success) return res.status(422).json({ ok: false, say: 'Invalid call id.' });
    const call = db().q.call.get(id.data);
    if (!call) return res.status(404).json({ ok: false, say: 'Unknown call.' });
    endCallOnce(call.id, call.ended_at);
    res.json({ ok: true });
  });

  return r;
}

/** Marks a call ended and triggers the async summary exactly once (browser end or room_finished). */
export function endCallOnce(callId: string, endedAt: string | null): void {
  if (endedAt) return;
  db().q.endCall.run(now().toISOString(), callId);
  log.info('call_ended', { callId });
  setImmediate(() => hooks.onCallEnded(callId));
}
