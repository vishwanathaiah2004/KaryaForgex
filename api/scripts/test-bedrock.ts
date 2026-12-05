/** Connectivity check for AWS Bedrock Converse. Prints model reply and latency only. */
import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime';
import { loadEnv } from '../src/env.js';

const e = loadEnv();
const missing = (['AWS_REGION', 'BEDROCK_MODEL_ID'] as const).filter((k) => !e[k]);
if (missing.length) {
  console.error(`Missing in api/.env: ${missing.join(', ')}`);
  process.exit(1);
}

const client = new BedrockRuntimeClient({ region: e.AWS_REGION });
const started = Date.now();
try {
  const out = await client.send(
    new ConverseCommand({
      modelId: e.BEDROCK_MODEL_ID,
      messages: [{ role: 'user', content: [{ text: 'Reply with exactly: OK' }] }],
      inferenceConfig: { maxTokens: 10, temperature: 0 },
    }),
    { abortSignal: AbortSignal.timeout(15000) },
  );
  const reply = out.output?.message?.content?.map((c) => c.text ?? '').join('') ?? '';
  console.log(`model=${e.BEDROCK_MODEL_ID} region=${e.AWS_REGION} latency=${Date.now() - started}ms`);
  console.log(`reply: ${JSON.stringify(reply.trim())}`);
  process.exit(/ok/i.test(reply) ? 0 : 1);
} catch (err) {
  const x = err as { name?: string; message?: string; $metadata?: { httpStatusCode?: number } };
  console.error(`Bedrock error: ${x.name} (HTTP ${x.$metadata?.httpStatusCode ?? '?'}): ${x.message}`);
  process.exit(1);
}
