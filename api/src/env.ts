import { z } from 'zod';

const optionalSecret = z.string().trim().optional().transform((v) => (v ? v : undefined));

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  PUBLIC_API_URL: z.string().url().transform((u) => u.replace(/\/+$/, '')),
  WEB_ORIGIN: z
    .string()
    .min(1)
    .transform((s) => s.split(',').map((o) => o.trim()).filter(Boolean))
    .pipe(z.array(z.string().url()).min(1)),
  HEYKOALA_API_KEY: optionalSecret,
  HEYKOALA_WEBCALL_URL: z.string().url().default('https://worker.heykoala.ai/webCall'),
  WEBHOOK_SECRET: z.string().min(24, 'WEBHOOK_SECRET must be at least 24 chars'),
  TOOL_SIGNING_SECRET: z.string().min(32, 'TOOL_SIGNING_SECRET must be at least 32 chars'),
  DEMO_PIN: z.string().regex(/^\d{4,8}$/, 'DEMO_PIN must be 4-8 digits'),
  AWS_REGION: optionalSecret,
  AWS_ACCESS_KEY_ID: optionalSecret,
  AWS_SECRET_ACCESS_KEY: optionalSecret,
  AWS_SESSION_TOKEN: optionalSecret,
  BEDROCK_MODEL_ID: optionalSecret,
  DEMO_NOW: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? v : undefined))
    .refine((v) => v === undefined || !Number.isNaN(Date.parse(v)), 'DEMO_NOW must be an ISO date-time'),
  DB_PATH: z.string().default('karyaai.db'),
  CALL_TTL_MINUTES: z.coerce.number().int().min(1).max(120).default(30),
});

export type Env = z.infer<typeof envSchema>;

/** Parse env; on failure print only the variable names and messages, never values. */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment (api/.env):\n${problems}`);
  }
  return parsed.data;
}

let cached: Env | undefined;
export function env(): Env {
  cached ??= loadEnv();
  return cached;
}
