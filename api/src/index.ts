import { env } from './env.js';
import { applyTunnelToProcessEnv, watchTunnelFile } from './tunnel-env.js';
import { createApp } from './app.js';
import { db } from './db.js';
import { seedDemo } from './seed.js';
import { now } from './clock.js';
import { log } from './log.js';

// PUBLIC_API_URL: api/.env, overridden live by api/.env.tunnel (npm run tunnel).
const baseUrl = process.env.PUBLIC_API_URL?.replace(/\/+$/, '') || undefined;
const tunnelUrl = applyTunnelToProcessEnv();
const e = env();
watchTunnelFile(baseUrl);
// Seed on first boot (empty DB). Use `npm run seed -w api` to reset for another rehearsal.
const { raw } = db();
const count = raw.prepare('SELECT COUNT(*) AS n FROM orders').get() as { n: number };
if (count.n === 0) {
  seedDemo(db(), now());
  log.info('db_seeded');
}
const app = createApp();
app.listen(e.PORT, () => {
  log.info('api_listening', { port: e.PORT, demoNow: e.DEMO_NOW ?? 'real-time', publicUrl: new URL(e.PUBLIC_API_URL).host, publicUrlSource: tunnelUrl ? '.env.tunnel' : '.env' });
});
