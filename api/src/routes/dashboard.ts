/** Dashboard read API: GET /api/state and GET /api/stream (SSE). Both require x-demo-pin. */
import { Router } from 'express';
import { requireDemoPin } from '../security.js';
import { buildState } from '../state.js';
import { attachSse } from '../events.js';

export function dashboardRouter() {
  const r = Router();
  r.use(requireDemoPin);
  r.get('/state', (_req, res) => {
    res.set('cache-control', 'no-store').json(buildState());
  });
  r.get('/stream', (_req, res) => {
    attachSse(res, { type: 'state', data: buildState() });
  });
  return r;
}
