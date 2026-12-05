import { describe, it, expect, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { env } from '../src/env.js';
import { readTunnelUrl, watchTunnelFile } from '../src/tunnel-env.js';

const dir = mkdtempSync(join(tmpdir(), 'karyaai-tunnel-'));
const file = join(dir, '.env.tunnel');
const original = env().PUBLIC_API_URL;
const write = (s: string) => writeFileSync(file, s);
const until = async (fn: () => boolean, ms = 5000) => {
  const t0 = Date.now();
  while (!fn() && Date.now() - t0 < ms) await new Promise((r) => setTimeout(r, 100));
  return fn();
};

afterEach(() => {
  rmSync(file, { force: true });
  env().PUBLIC_API_URL = original;
});

describe('api/.env.tunnel', () => {
  it('reads PUBLIC_API_URL (https origin only)', () => {
    expect(readTunnelUrl(file)).toBeUndefined();
    write('# comment\nPUBLIC_API_URL=https://abc-def.trycloudflare.com/\n');
    expect(readTunnelUrl(file)).toBe('https://abc-def.trycloudflare.com');
    for (const bad of ['PUBLIC_API_URL=http://abc.trycloudflare.com', 'PUBLIC_API_URL=https://abc.trycloudflare.com/x', 'PUBLIC_API_URL=not a url', 'OTHER=https://x.com']) {
      write(bad);
      expect(readTunnelUrl(file)).toBeUndefined();
    }
  });

  it('switches the live PUBLIC_API_URL when the file appears, changes and is removed', async () => {
    const stop = watchTunnelFile('https://base.example', file);
    try {
      write('PUBLIC_API_URL=https://one.trycloudflare.com\n');
      expect(await until(() => env().PUBLIC_API_URL === 'https://one.trycloudflare.com')).toBe(true);
      write('PUBLIC_API_URL=https://two-two.trycloudflare.com\n');
      expect(await until(() => env().PUBLIC_API_URL === 'https://two-two.trycloudflare.com')).toBe(true);
      rmSync(file);
      expect(await until(() => env().PUBLIC_API_URL === 'https://base.example')).toBe(true);
    } finally {
      stop();
    }
  }, 20_000);
});
