/**
 * Connectivity check: AWS Bedrock (Claude Haiku 5.5) via the ForgeX OpenRouter gateway.
 * Asks for "OK" through the forced tool. Prints model, provider and latency only.
 */
import { z } from 'zod';
import { loadEnv } from '../src/env.js';
import { callStructured, llmUsage } from '../src/llm.js';

const e = loadEnv();
if (!e.OPENROUTER_API_KEY) {
  console.error('OPENROUTER_API_KEY is missing in api/.env');
  process.exit(1);
}
const result = await callStructured({
  toolName: 'reply',
  toolDescription: 'Return the reply text.',
  parameters: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false },
  schema: z.object({ text: z.string() }),
  system: 'You are a connectivity check.',
  user: 'Call the reply tool with text exactly "OK".',
  maxTokens: 50,
});
if (!result.ok) {
  console.error(`LLM call failed: ${result.reason}`);
  process.exitCode = 1;
} else {
  console.log(`model=${result.model} provider=${result.provider ?? '(not reported)'} latency=${result.latencyMs}ms`);
  console.log(`reply=${JSON.stringify(result.data.text)} tokens=${llmUsage.totalTokens} pinFailures=${llmUsage.providerPinFailures}`);
  process.exitCode = result.data.text.trim().toUpperCase() === 'OK' ? 0 : 1;
}
