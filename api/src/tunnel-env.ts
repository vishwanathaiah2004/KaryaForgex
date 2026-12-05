/**
 * api/.env.tunnel (written by `npm run tunnel`, git-ignored) overrides PUBLIC_API_URL from api/.env.
 * The API polls the file, so a new cloudflared address applies to the next call without a restart;
 * when the file is removed (tunnel stopped) the .env value is used again.
 */
import { existsSync, readFileSync, unwatchFile, watchFile } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { env } from './env.js';
import { log } from './log.js';

export const TUNNEL_ENV_PATH = fileURLToPath(new URL('../.env.tunnel', import.meta.url));

/** PUBLIC_API_URL from the tunnel file, or undefined if missing/invalid. Only https URLs are accepted. */
export function readTunnelUrl(path = TUNNEL_ENV_PATH): string | undefined {
  if (!existsSync(path)) return undefined;
  const m = readFileSync(path, 'utf8').match(/^\s*PUBLIC_API_URL\s*=\s*(\S+)\s*$/m);
  if (!m) return undefined;
  try {
    const u = new URL(m[1]!);
    if (u.protocol !== 'https:' || u.pathname !== '/' || u.search || u.hash) return undefined;
    return u.origin;
  } catch {
    return undefined;
  }
}

/** Call before the first env(): lets a tunnel file stand in for a missing/old PUBLIC_API_URL at boot. */
export function applyTunnelToProcessEnv(path = TUNNEL_ENV_PATH): string | undefined {
  const url = readTunnelUrl(path);
  if (url) process.env.PUBLIC_API_URL = url;
  return url;
}

/** Poll the tunnel file and update the live PUBLIC_API_URL. Returns a stop function. */
export function watchTunnelFile(baseUrl: string | undefined, path = TUNNEL_ENV_PATH): () => void {
  let current = env().PUBLIC_API_URL;
  const apply = () => {
    const next = readTunnelUrl(path) ?? baseUrl ?? current;
    if (next === current) return;
    current = next;
    env().PUBLIC_API_URL = next;
    log.info('public_url_changed', { source: next === baseUrl ? 'env' : 'tunnel', host: new URL(next).host });
  };
  watchFile(path, { interval: 1000 }, apply);
  return () => unwatchFile(path, apply);
}
