import { env } from './env.js';
import { createApp } from './app.js';
import { db } from './db.js';
import { seedDemo } from './seed.js';
import { now } from './clock.js';
import { log } from './log.js';

const e = env();
// Seed on first boot (empty DB). Use `npm run seed -w api` to reset for another rehearsal.
const { raw } = db();
const count = raw.prepare('SELECT COUNT(*) AS n FROM orders').get() as { n: number };
if (count.n === 0) {
  seedDemo(db(), now());
  log.info('db_seeded');
}
const app = createApp();
app.listen(e.PORT, () => {
  log.info('api_listening', { port: e.PORT, demoNow: e.DEMO_NOW ?? 'real-time' });
});
