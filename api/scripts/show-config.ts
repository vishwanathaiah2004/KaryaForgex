/**
 * Prints a redacted example agent config (supervisor or owner) exactly as /hk/webhook builds it.
 * Usage: npm run show-config -w api [-- owner]   (in-memory DB; tokens and the webhook secret are redacted)
 */
import { randomBytes } from 'node:crypto';
process.env.DB_PATH = ':memory:';
process.env.DEMO_PIN ||= '2468';
process.env.WEB_ORIGIN ||= 'http://localhost:3000';
process.env.PUBLIC_API_URL ||= 'https://YOUR-TUNNEL.trycloudflare.com';
process.env.WEBHOOK_SECRET ||= randomBytes(24).toString('hex');
process.env.TOOL_SIGNING_SECRET ||= randomBytes(32).toString('hex');

const { db } = await import('../src/db.js');
const { seedDemo } = await import('../src/seed.js');
const { now } = await import('../src/clock.js');
const { buildAgentConfig, redactConfig, SUPERVISOR_GREETING } = await import('../src/heykoala.js');
seedDemo(db(), now());
const role = process.argv.includes('owner') ? 'owner' : 'supervisor';
const cfg = buildAgentConfig({
  role, language: 'en', callToken: 'secret', personName: role === 'owner' ? 'Prakash Shetty' : 'Ravi',
  orders: db().q.orders.all(), machines: db().q.machines.all(), firstMessage: SUPERVISOR_GREETING.en,
});
const out = redactConfig(cfg);
console.log(JSON.stringify({ ...out, system_prompt: `${out.system_prompt.slice(0, 160)}… (${out.system_prompt.length} chars)` }, null, 2));
