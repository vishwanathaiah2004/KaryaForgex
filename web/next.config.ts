import type { NextConfig } from 'next';

/** Express API (server-side only). The browser talks to Next on one origin; Next proxies to the API. */
const API_URL = process.env.API_URL ?? 'http://localhost:4000';

const nextConfig: NextConfig = {
  cacheComponents: true,
  devIndicators: false,
  partialPrefetching: true,
  // Phones reach the dev server through a cloudflared quick tunnel (new random host on every restart) or the LAN.
  // Never hard-code a tunnel host here; the wildcard covers every *.trycloudflare.com URL.
  allowedDevOrigins: ['*.trycloudflare.com', '192.168.0.118', '192.168.*.*', '10.*.*.*'],
  turbopack: {
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
  async redirects() {
    return [{ source: '/', destination: '/dashboard', permanent: false }];
  },
  async rewrites() {
    return [
      { source: '/api/:path*', destination: `${API_URL}/api/:path*` },
      // One tunnel on :3000 also serves Hey Koala: webhook + tools are proxied to the API.
      { source: '/hk/:path*', destination: `${API_URL}/hk/:path*` },
      { source: '/tools/:path*', destination: `${API_URL}/tools/:path*` },
      { source: '/health', destination: `${API_URL}/health` },
    ];
  },
};

export default nextConfig;
