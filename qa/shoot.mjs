/**
 * Visual QA: screenshot every route at its design size next to the Stitch export, and record console errors /
 * failed requests. Usage: QA_PIN=<pin> node qa/shoot.mjs [suffix]   (app must be running on :3000)
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const base = process.env.QA_BASE ?? 'http://localhost:3000';
const pin = process.env.QA_PIN;
if (!pin) throw new Error('QA_PIN required');
const suffix = process.argv[2] ?? '';
const out = resolve('qa/screenshots');
mkdirSync(out, { recursive: true });
const design = (d) => pathToFileURL(resolve('stitch_karyaai_factory_voice_supervisor/stitch_karyaai_factory_voice_supervisor', d, 'code.html')).href;

const shots = [
  { name: 'dashboard', url: '/dashboard', design: 'operations_dashboard', w: 1440, h: 1024 },
  { name: 'order-482', url: '/orders/482', design: 'order_detail_482', w: 1440, h: 1024 },
  { name: 'supervisor', url: '/supervisor', design: 'supervisor_app', w: 390, h: 884 },
  { name: 'owner', url: '/owner', design: 'owner_alert_call', w: 390, h: 884 },
  { name: 'dashboard-mobile', url: '/dashboard', w: 390, h: 884 },
];

const browser = await chromium.launch();
const problems = [];
for (const s of shots) {
  const ctx = await browser.newContext({ viewport: { width: s.w, height: s.h }, deviceScaleFactor: 1 });
  await ctx.addInitScript((p) => localStorage.setItem('karyaai.pin', p), pin);
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') problems.push(`[${s.name}] console.${m.type()}: ${m.text().slice(0, 200)}`); });
  page.on('pageerror', (e) => problems.push(`[${s.name}] pageerror: ${e.message.slice(0, 200)}`));
  page.on('requestfailed', (r) => { if (!r.url().includes('/api/stream')) problems.push(`[${s.name}] requestfailed: ${r.url()} ${r.failure()?.errorText}`); });
  page.on('response', (r) => { if (r.status() >= 400) problems.push(`[${s.name}] HTTP ${r.status()} ${r.url()}`); });
  await page.goto(base + s.url, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${out}/${s.name}${suffix}.png`, fullPage: true });
  if (s.design) {
    const d = await ctx.newPage();
    await d.goto(design(s.design), { waitUntil: 'networkidle' }).catch(() => {});
    await d.waitForTimeout(1200);
    await d.screenshot({ path: `${out}/${s.name}-design.png`, fullPage: true });
  }
  await ctx.close();
}
await browser.close();
console.log(problems.length ? problems.join('\n') : 'no console errors / failed requests');
