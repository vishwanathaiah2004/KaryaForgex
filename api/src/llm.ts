/**
 * Reasoning client: AWS Bedrock (Claude Haiku 5.5) via the ForgeX OpenRouter gateway.
 *
 * - OpenAI-compatible chat completions on OpenRouter, provider pinned to `amazon-bedrock`
 *   (allow_fallbacks: false) so inference stays on Bedrock per ForgeX rules.
 * - Structured output: exactly one function tool + forced tool_choice; arguments are zod-validated.
 * - 10 s timeout, 1 retry. Callers supply a deterministic template fallback, so the demo never shows an empty alert.
 * - Logs only model, provider, latency and token usage. Never prompts, outputs or keys.
 */
import { z } from 'zod';
import { env } from './env.js';
import { log } from './log.js';

export const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const REFERER = 'https://github.com/karyaai/karyaai';
const PINNED_PROVIDER = { order: ['amazon-bedrock'], allow_fallbacks: false } as const;

export const llmUsage = {
  requests: 0,
  failures: 0,
  promptTokens: 0,
  completionTokens: 0,
  totalTokens: 0,
  /** Set when the Bedrock-pinned request returned a provider error and we retried unpinned. */
  providerPinFailures: 0,
  lastProvider: null as string | null,
};

export interface StructuredRequest<T> {
  toolName: string;
  toolDescription: string;
  /** JSON schema for the tool arguments. */
  parameters: Record<string, unknown>;
  schema: z.ZodType<T>;
  system: string;
  user: string;
  maxTokens?: number;
  timeoutMs?: number;
  /** Total attempts (default 2 = one retry). */
  attempts?: number;
}

export type StructuredResult<T> =
  | { ok: true; data: T; model: string; provider: string | null; latencyMs: number }
  | { ok: false; reason: string };

const completionSchema = z.object({
  model: z.string().optional(),
  provider: z.string().optional(),
  usage: z
    .object({ prompt_tokens: z.number().optional(), completion_tokens: z.number().optional(), total_tokens: z.number().optional() })
    .optional(),
  choices: z
    .array(
      z.object({
        message: z.object({
          tool_calls: z
            .array(z.object({ function: z.object({ name: z.string(), arguments: z.string() }) }))
            .optional(),
        }),
      }),
    )
    .min(1),
});

class ProviderError extends Error {}

async function once<T>(req: StructuredRequest<T>, pinProvider: boolean): Promise<StructuredResult<T> & { ok: true }> {
  const e = env();
  if (!e.OPENROUTER_API_KEY) throw new Error('OPENROUTER_API_KEY not configured');
  const body: Record<string, unknown> = {
    model: e.LLM_MODEL,
    temperature: 0.2,
    max_tokens: Math.min(req.maxTokens ?? 400, 400),
    messages: [
      { role: 'system', content: req.system },
      { role: 'user', content: req.user },
    ],
    tools: [{ type: 'function', function: { name: req.toolName, description: req.toolDescription, parameters: req.parameters } }],
    tool_choice: { type: 'function', function: { name: req.toolName } },
  };
  if (pinProvider) body.provider = PINNED_PROVIDER;

  const started = Date.now();
  llmUsage.requests++;
  const res = await fetch(OPENROUTER_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${e.OPENROUTER_API_KEY}`,
      'HTTP-Referer': REFERER,
      'X-Title': 'KaryaAI',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(req.timeoutMs ?? 10_000),
  });
  const latencyMs = Date.now() - started;
  const json: unknown = await res.json().catch(() => undefined);
  if (!res.ok) {
    const err = (json as { error?: { message?: string; metadata?: { provider_name?: string } } } | undefined)?.error;
    const msg = String(err?.message ?? `HTTP ${res.status}`).slice(0, 160);
    const isProvider = Boolean(err?.metadata?.provider_name) || /provider|endpoint/i.test(msg);
    log.warn('llm_http_error', { status: res.status, latencyMs, providerError: isProvider, message: msg });
    if (pinProvider && isProvider) throw new ProviderError(msg);
    throw new Error(`LLM HTTP ${res.status}`);
  }
  const parsed = completionSchema.parse(json);
  const u = parsed.usage ?? {};
  llmUsage.promptTokens += u.prompt_tokens ?? 0;
  llmUsage.completionTokens += u.completion_tokens ?? 0;
  llmUsage.totalTokens += u.total_tokens ?? (u.prompt_tokens ?? 0) + (u.completion_tokens ?? 0);
  llmUsage.lastProvider = parsed.provider ?? null;
  log.info('llm_ok', {
    model: parsed.model ?? e.LLM_MODEL,
    provider: parsed.provider ?? null,
    latencyMs,
    promptTokens: u.prompt_tokens,
    completionTokens: u.completion_tokens,
    pinned: pinProvider,
  });
  const call = parsed.choices[0]?.message.tool_calls?.find((t) => t.function.name === req.toolName);
  if (!call) throw new Error('LLM did not call the forced tool');
  const data = req.schema.parse(JSON.parse(call.function.arguments));
  return { ok: true, data, model: parsed.model ?? e.LLM_MODEL, provider: parsed.provider ?? null, latencyMs };
}

/** One structured call with 1 retry. On a Bedrock-pin provider error, the retry drops the provider block. */
export async function callStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
  let pin = true;
  let lastReason = 'unknown';
  for (let attempt = 1; attempt <= (req.attempts ?? 2); attempt++) {
    try {
      return await once(req, pin);
    } catch (err) {
      if (err instanceof ProviderError) {
        llmUsage.providerPinFailures++;
        log.warn('llm_provider_pin_failed_retrying_unpinned', { tool: req.toolName });
        pin = false;
      }
      lastReason = err instanceof Error ? `${err.name}: ${err.message}`.slice(0, 160) : 'error';
      log.warn('llm_attempt_failed', { tool: req.toolName, attempt, reason: lastReason });
    }
  }
  llmUsage.failures++;
  return { ok: false, reason: lastReason };
}
