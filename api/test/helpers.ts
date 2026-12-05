import request from 'supertest';
import { createApp } from '../src/app.js';
import { openDb, setDb } from '../src/db.js';
import { seedDemo } from '../src/seed.js';
import { now } from '../src/clock.js';
import type { StartWebCall } from '../src/heykoala.js';

export const PIN = '2468';
export const K = 'test-webhook-secret-0123456789abcdef';

export const fakeStartWebCall: StartWebCall = async ({ callId }) => ({ token: `lk-token-${callId}`, room_name: `room-${callId}` });

export function freshApp() {
  const d = openDb(':memory:');
  seedDemo(d, now());
  setDb(d);
  return { app: createApp({ startWebCall: fakeStartWebCall }), d };
}

/** Starts a call like the browser, then fetches the agent config like Hey Koala. Returns callId + tool token. */
export async function startCall(app: ReturnType<typeof createApp>, role: 'supervisor' | 'owner') {
  const start = await request(app).post('/api/calls/start').set('x-demo-pin', PIN).send({ role });
  if (start.status !== 200) throw new Error(`start failed ${start.status}`);
  const callId = start.body.callId as string;
  const hook = await request(app).post(`/hk/webhook?k=${K}`).send({ room_name: start.body.room_name, phone_number: null, metadata: { callId, role } });
  if (hook.status !== 200) throw new Error(`webhook failed ${hook.status}`);
  const token = hook.body.tools[0].headers['x-call-token'] as string;
  return { callId, token, config: hook.body, start: start.body };
}
