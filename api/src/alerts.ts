/**
 * Async reasoning pipeline. Triggered (via service hooks) when an order's status worsens or a call ends.
 * Voice tools never wait on this: a template alert is stored and pushed immediately, then upgraded
 * in place when the LLM answer arrives (10 s timeout, 1 retry, template fallback).
 */
import { db } from './db.js';
import { now } from './clock.js';
import { hooks, riskFor, publishState } from './service.js';
import { computeOptions, holdForecast } from './options.js';
import { explainRisk, explainRiskTemplate, summarizeCall, type ExplainInput } from './reasoning.js';
import { publish } from './events.js';
import { alertView } from './state.js';
import { log } from './log.js';

const inFlight = new Set<string>();

function explainInput(orderId: string): ExplainInput | null {
  const { q } = db();
  const order = q.order.get(orderId);
  if (!order) return null;
  const t = now();
  const machines = q.machines.all();
  const risk = riskFor(order, t);
  const machineDown = machines.find((m) => m.id === order.machine_id)?.status === 'down';
  return {
    order,
    risk,
    issues: q.issues.all(),
    machines,
    options: computeOptions(order, machines, q.orders.all(), t),
    projectedAt: risk.forecastAt ?? holdForecast(order, machineDown, t),
  };
}

/** Creates the alert for an order. Resolves when the LLM upgrade (or fallback) is done. */
export async function generateAlert(orderId: string): Promise<number | null> {
  if (inFlight.has(orderId)) return null;
  inFlight.add(orderId);
  try {
    const input = explainInput(orderId);
    if (!input || input.risk.status === 'green') return null;
    const { q } = db();
    const existing = q.latestOpenAlertForOrder.get(orderId);
    if (existing && existing.level === input.risk.status) return existing.id; // one open alert per order and level
    const tpl = explainRiskTemplate(input);
    const info = q.insertAlert.run({
      order_id: orderId, level: input.risk.status, headline: tpl.headline, cause: tpl.cause, recommendation: tpl.recommendation.detail,
      recommended_action: tpl.recommendation.action, options_json: JSON.stringify(input.options), spoken_brief: tpl.spoken_brief,
      source: 'template', created_at: now().toISOString(),
    });
    const id = Number(info.lastInsertRowid);
    publish('alert', alertView(q.alert.get(id)!));
    publishState();

    const started = Date.now();
    const { data, source } = await explainRisk(input);
    if (source === 'llm') {
      q.updateAlertText.run({ id, headline: data.headline, cause: data.cause, recommendation: data.recommendation.detail, recommended_action: data.recommendation.action, spoken_brief: data.spoken_brief, source });
      publish('alert', alertView(q.alert.get(id)!));
      publishState();
    }
    log.info('alert_ready', { orderId, alertId: id, source, ms: Date.now() - started });
    return id;
  } catch (err) {
    log.error('alert_failed', { orderId, name: (err as Error).name });
    return null;
  } finally {
    inFlight.delete(orderId);
  }
}

export async function summarizeEndedCall(callId: string): Promise<void> {
  const { q } = db();
  try {
    const lines = q.transcript.all(callId);
    const logs = q.logsForCall.all(callId);
    const issues = q.issuesForCall.all(callId);
    const decisions = q.decisionsForCall.all(callId).map((a) => `Approved ${a.decision} for #${a.order_id}`);
    const { data, source } = await summarizeCall(lines, logs, issues, decisions);
    q.setCallSummary.run(data.summary, JSON.stringify({ ...data, source }), callId);
    publish('call_summary', { call_id: callId, ...data, source });
    publishState();
    log.info('call_summary_ready', { callId, source });
  } catch (err) {
    log.error('call_summary_failed', { callId, name: (err as Error).name });
  }
}

export function installReasoningHooks(): void {
  hooks.onWorsened = (id) => void generateAlert(id);
  hooks.onCallEnded = (id) => void summarizeEndedCall(id);
}
