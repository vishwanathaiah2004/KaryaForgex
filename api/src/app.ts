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
      origin: (origin, cb) => cb(null, !origin || env().WEB_ORIGIN.includes(origin)),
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
