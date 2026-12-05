import { env } from './env.js';
import { createApp } from './app.js';
import { log } from './log.js';

const e = env();
const app = createApp();
app.listen(e.PORT, () => {
  log.info('api_listening', { port: e.PORT, demoNow: e.DEMO_NOW ?? 'real-time' });
});
