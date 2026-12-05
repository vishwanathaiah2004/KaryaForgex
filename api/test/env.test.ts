import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { loadEnv } from '../src/env.js';
import { createApp } from '../src/app.js';

describe('env validation', () => {
  it('rejects weak secrets and bad pin without echoing values', () => {
    expect(() =>
      loadEnv({ PUBLIC_API_URL: 'https://x.test', WEB_ORIGIN: 'http://localhost:3000', WEBHOOK_SECRET: 'short-secret-value', TOOL_SIGNING_SECRET: 'x', DEMO_PIN: 'abcd' }),
    ).toThrowError(/WEBHOOK_SECRET[\s\S]*TOOL_SIGNING_SECRET[\s\S]*DEMO_PIN/);
    try {
      loadEnv({ PUBLIC_API_URL: 'https://x.test', WEB_ORIGIN: 'http://localhost:3000', WEBHOOK_SECRET: 'short-secret-value', TOOL_SIGNING_SECRET: 'x', DEMO_PIN: '1' });
    } catch (err) {
      expect(String(err)).not.toContain('short-secret-value');
    }
  });
  it('parses the test env', () => {
    const e = loadEnv();
    expect(e.WEB_ORIGIN).toEqual(['http://localhost:3000']);
    expect(e.DEMO_NOW).toBe('2024-12-05T14:32:00+05:30');
  });
});

describe('health', () => {
  it('GET /health', async () => {
    const res = await request(createApp()).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.llm).toMatchObject({ totalTokens: 0, providerPinFailures: 0 });
    expect(res.headers['x-powered-by']).toBeUndefined();
  });
});
