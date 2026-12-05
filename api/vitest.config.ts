import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    env: {
      NODE_ENV: 'test',
      PORT: '4999',
      PUBLIC_API_URL: 'https://example.test',
      WEB_ORIGIN: 'http://localhost:3000',
      WEBHOOK_SECRET: 'test-webhook-secret-0123456789abcdef',
      TOOL_SIGNING_SECRET: 'test-tool-signing-secret-0123456789abcdef',
      DEMO_PIN: '2468',
      DEMO_NOW: '2024-12-05T14:32:00+05:30',
      DB_PATH: ':memory:',
      OPENROUTER_API_KEY: '',
      LLM_MODEL: 'anthropic/claude-haiku-5.5',
      HEYKOALA_API_KEY: '',
    },
  },
});
