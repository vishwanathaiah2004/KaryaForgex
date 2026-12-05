#!/usr/bin/env node
/**
 * npm run tunnel: starts a cloudflared quick tunnel to the web app (:3000), writes the new
 * https://<name>.trycloudflare.com address to api/.env.tunnel (PUBLIC_API_URL only, git-ignored),
 * waits until it answers, then prints the phone URLs. The running API picks the address up within
 * about a second (no restart). Ctrl+C stops the tunnel and removes api/.env.tunnel.
 * Never reads api/.env.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TUNNEL_FILE = join(ROOT, 'api', '.env.tunnel');
const TARGET = process.env.TUNNEL_TARGET ?? 'http://localhost:3000';
if (!/^https?:\/\/[a-z0-9.-]+(:\d{1,5})?$/i.test(TARGET)) {
  console.error('TUNNEL_TARGET must look like http://localhost:3000');
  process.exit(1);
}
const URL_RE = /https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/;

function cleanup() {
  if (existsSync(TUNNEL_FILE)) rmSync(TUNNEL_FILE, { force: true });
}

const hasBinary = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['cloudflared'], { stdio: 'ignore' }).status === 0;
const [cmd, args] = hasBinary
  ? ['cloudflared', ['tunnel', '--no-autoupdate', '--url', TARGET]]
  : ['npx', ['--yes', 'cloudflared', 'tunnel', '--no-autoupdate', '--url', TARGET]];
cleanup(); // a leftover file from a closed window would point the API at a dead address
console.log(`Starting tunnel to ${TARGET} (${hasBinary ? 'cloudflared' : 'npx cloudflared'})…`);

// Windows needs a shell for npx(.cmd); the arguments are fixed constants, so pass one command string.
const child = process.platform === 'win32'
  ? spawn([cmd, ...args].join(' '), { shell: true, stdio: ['ignore', 'pipe', 'pipe'] })
  : spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
let url;
let tail = '';

function onOutput(chunk) {
  const text = chunk.toString();
  if (url) return;
  tail = (tail + text).slice(-4000);
  const m = tail.match(URL_RE);
  if (!m) return;
  url = m[0];
  const tmp = `${TUNNEL_FILE}.tmp`;
  writeFileSync(tmp, `# Written by npm run tunnel; removed when the tunnel stops. Overrides PUBLIC_API_URL in api/.env.\nPUBLIC_API_URL=${url}\n`);
  renameSync(tmp, TUNNEL_FILE);
  console.log(`\nTunnel address: ${url}\nWrote api/.env.tunnel — the API switches to it within a second (no restart).`);
  void waitUntilLive(url);
}
child.stdout.on('data', onOutput);
child.stderr.on('data', onOutput);

async function waitUntilLive(base) {
  process.stdout.write('Waiting for the address to go live');
  const t0 = Date.now();
  while (Date.now() - t0 < 90_000) {
    try {
      const res = await fetch(`${base}/health`, { signal: AbortSignal.timeout(5000) });
      if (res.ok) {
        console.log(' ✓\n');
        printPhoneUrls(base);
        return;
      }
      if (res.status >= 500) {
        console.log(`\n${base}/health returned ${res.status}: is "npm run dev" running?`);
        printPhoneUrls(base);
        return;
      }
    } catch {
      /* DNS for a fresh quick tunnel takes a few seconds */
    }
    process.stdout.write('.');
    await new Promise((r) => setTimeout(r, 2000));
  }
  console.log('\nThe address did not answer within 90 s. Is "npm run dev" running? It may still come up shortly.');
  printPhoneUrls(base);
}

function printPhoneUrls(base) {
  console.log('Open on your phone (add your DEMO_PIN):');
  console.log(`  Supervisor: ${base}/supervisor?pin=<DEMO_PIN>`);
  console.log(`  Owner:      ${base}/owner?pin=<DEMO_PIN>`);
  console.log(`  Dashboard:  ${base}/dashboard?pin=<DEMO_PIN>   (laptop: http://localhost:3000/dashboard)`);
  console.log('\nKeep this terminal open. Ctrl+C stops the tunnel and removes api/.env.tunnel.');
}

child.on('exit', (code) => {
  cleanup();
  if (!url) console.error(`cloudflared exited (code ${code}) before printing a tunnel address.\n${tail.slice(-800)}`);
  else console.log('Tunnel stopped; removed api/.env.tunnel (API falls back to PUBLIC_API_URL in api/.env).');
  process.exit(code ?? 0);
});
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(sig, () => {
    cleanup();
    if (process.platform === 'win32' && child.pid) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    else child.kill();
    setTimeout(() => process.exit(0), 1500).unref();
  });
}
process.on('exit', cleanup);
