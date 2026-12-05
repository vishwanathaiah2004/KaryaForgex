/** Dashboard read API: GET /api/state, GET /api/stream (SSE), GET /api/debug/last-config (DEBUG_VOICE only). All require x-demo-pin. */
import { Router } from 'express';
import { requireDemoPin } from '../security.js';
import { buildState } from '../state.js';
import { attachSse } from '../events.js';
import { env } from '../env.js';
import { getLastConfig } from '../debug.js';

export function dashboardRouter() {
  const r = Router();
  r.use(requireDemoPin);
  r.get('/state', (_req, res) => {
    res.set('cache-control', 'no-store').json(buildState());
  });
  r.get('/stream', (_req, res) => {
    attachSse(res, { type: 'state', data: buildState() });
  });
  r.get('/debug/last-config', (_req, res) => {
    if (!env().DEBUG_VOICE) return res.status(404).json({ ok: false, say: 'Not found.' });
    const last = getLastConfig();
    if (!last) return res.status(404).json({ ok: false, say: 'No call has been configured since the API started.' });
    res.set('cache-control', 'no-store').json(last);
  });
  return r;
}
