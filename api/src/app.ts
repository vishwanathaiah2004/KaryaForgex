import express, { type ErrorRequestHandler } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { env } from './env.js';
import { log } from './log.js';
import { llmUsage } from './llm.js';
import { startWebCall as realStartWebCall, type StartWebCall } from './heykoala.js';
import { toolsRouter } from './routes/tools.js';
import { callsRouter } from './routes/calls.js';
import { webhookRouter } from './routes/webhook.js';
import { dashboardRouter } from './routes/dashboard.js';
import { installReasoningHooks } from './alerts.js';

const TOOL_NAMES: Record<string, string> = {
  '/tools/log-progress': 'log_progress', '/tools/report-issue': 'report_issue', '/tools/my-next-task': 'get_my_next_task',
  '/tools/at-risk': 'get_at_risk_orders', '/tools/approve-action': 'approve_action', '/tools/ask-factory': 'ask_factory',
  '/tools/create-order': 'create_order', '/hk/webhook': 'webhook', '/hk/events': 'events',
};

/** DEBUG_VOICE=true: one line per /hk and /tools request. No tokens, query strings or bodies. */
const voiceDebug: express.RequestHandler = (req, res, next) => {
  const t0 = performance.now();
  res.on('finish', () => {
    const path = (req.baseUrl + req.path).replace(/\/order-status\/.*/, '/order-status');
    log.info('voice_debug', {
      event: (res.locals.event as string | undefined) ?? (req.baseUrl === '/hk' ? 'config' : 'tool_call'),
      tool: TOOL_NAMES[path] ?? (path.startsWith('/tools/order-status') ? 'get_order_status' : path),
      callId: (res.locals.call?.id as string | undefined) ?? (res.locals.callId as string | undefined) ?? null,
      latencyMs: Math.round(performance.now() - t0),
      status: res.statusCode,
    });
  });
  next();
};

/** Quick-tunnel hosts change on every cloudflared restart: accept any https://<name>.trycloudflare.com, DEBUG_VOICE only. */
const TRYCLOUDFLARE = /^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/;
export function isAllowedOrigin(origin: string | undefined): boolean {
  if (!origin) return true;
  return env().WEB_ORIGIN.includes(origin) || (env().DEBUG_VOICE && TRYCLOUDFLARE.test(origin));
}

export interface AppDeps {
  startWebCall?: StartWebCall;
}

export function createApp(deps: AppDeps = {}) {
  installReasoningHooks();
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(
    cors({
      origin: (origin, cb) => cb(null, isAllowedOrigin(origin)),
      allowedHeaders: ['content-type', 'x-demo-pin'],
      methods: ['GET', 'POST'],
    }),
  );
  app.use(express.json({ limit: '50kb' }));

  app.get('/health', (_req, res) => {
    res.json({
      ok: true,
      llm: { requests: llmUsage.requests, failures: llmUsage.failures, totalTokens: llmUsage.totalTokens, providerPinFailures: llmUsage.providerPinFailures, lastProvider: llmUsage.lastProvider },
    });
  });

  if (env().DEBUG_VOICE) app.use(['/hk', '/tools'], voiceDebug);
  app.use('/api/calls', callsRouter(deps.startWebCall ?? realStartWebCall));
  app.use('/api', dashboardRouter());
  app.use('/hk', webhookRouter());
  app.use('/tools', toolsRouter());

  app.use((_req, res) => {
    res.status(404).json({ ok: false, say: 'Not found.' });
  });

  const onError: ErrorRequestHandler = (err, _req, res, _next) => {
    const status = typeof err?.status === 'number' ? err.status : 500;
    if (status === 413) return res.status(413).json({ ok: false, say: 'That request was too large.' });
    if (status === 400 && err?.type === 'entity.parse.failed') {
      return res.status(400).json({ ok: false, say: 'I could not read that request.' });
    }
    log.error('unhandled_error', { name: err?.name, message: String(err?.message ?? '').slice(0, 200) });
    res.status(500).json({ ok: false, say: 'Something went wrong on our side. Please try again.' });
  };
  app.use(onError);
  return app;
}
