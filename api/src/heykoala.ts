/**
 * Hey Koala integration (PRD section 9). Server only: the API key never leaves this process.
 */
import { env } from './env.js';
import type { Role } from './security.js';
import type { MachineRow, OrderRow } from './db.js';
import { ORDER_IDS, MACHINE_IDS } from './seed.js';
import { STATUS_WORDS, fmtDateTime } from './format.js';

export interface WebCallResult {
  token: string;
  room_name: string;
}
export type StartWebCall = (input: { callId: string; role: Role; personId: string; personName: string }) => Promise<WebCallResult>;

export class HeyKoalaError extends Error {
  constructor(public readonly status: number) {
    super(`Hey Koala webCall failed (HTTP ${status})`);
  }
}

export const startWebCall: StartWebCall = async ({ callId, role, personId, personName }) => {
  const e = env();
  if (!e.HEYKOALA_API_KEY) throw new HeyKoalaError(503);
  const res = await fetch(e.HEYKOALA_WEBCALL_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'X-API-Key': e.HEYKOALA_API_KEY },
    body: JSON.stringify({
      participant_name: personName,
      participant_identity: callId,
      webhook_url: `${e.PUBLIC_API_URL}/hk/webhook?k=${encodeURIComponent(e.WEBHOOK_SECRET)}`,
      metadata: { callId, role, personId },
      noise_cancellation: true,
      noise_cancellation_provider: 'krisp_viva',
      noise_cancellation_level: 75,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new HeyKoalaError(res.status);
  const json = (await res.json()) as Partial<WebCallResult>;
  if (typeof json.token !== 'string' || typeof json.room_name !== 'string') throw new HeyKoalaError(502);
  return { token: json.token, room_name: json.room_name };
};

export interface AgentContext {
  role: Role;
  callToken: string;
  personName: string;
  orders: OrderRow[];
  machines: MachineRow[];
  firstMessage: string;
}

function orderList(orders: OrderRow[]): string {
  return orders
    .map((o) => `#${o.id} ${o.part} for ${o.buyer}, ${o.qty_done}/${o.qty_total} done, machine ${o.machine_id}, due ${fmtDateTime(o.due_at)}, ${STATUS_WORDS[o.status]}`)
    .join('; ');
}
function machineList(machines: MachineRow[]): string {
  return machines.map((m) => `${m.id} (${m.name}, ${m.status})`).join('; ');
}

export function supervisorPrompt(ctx: AgentContext): string {
  return [
    'You are KaryaAI, a shift assistant on a factory floor. Callers are busy supervisors who may mix English, Kannada and Hindi.',
    'Keep every reply under 15 words.',
    'For each update, get the order number and the TOTAL pieces done so far, repeat the numbers back, and call log_progress only after the caller confirms.',
    'If they mention a stopped machine, call report_issue.',
    `Never invent order numbers; valid orders: ${orderList(ctx.orders)}.`,
    `Valid machines: ${machineList(ctx.machines)}. "Machine 2" means M-02.`,
    "If a tool returns an error, read its 'say' text.",
    "Reply in the caller's language.",
    `The caller is ${ctx.personName}.`,
  ].join(' ');
}

export function ownerPrompt(ctx: AgentContext): string {
  return [
    `You are KaryaAI, calling ${ctx.personName}, the factory owner, about orders that may ship late.`,
    'Keep every reply under 25 words. Speak plainly with numbers.',
    'Your first message already gave the brief. Answer questions using get_at_risk_orders if needed.',
    'Recovery actions: overtime, move_machine, split_batch, notify_buyer.',
    'When the owner clearly approves an action, call approve_action with the order_id and action, then read its say text.',
    'Never approve anything the owner did not say. If unclear, ask once.',
    `Orders: ${orderList(ctx.orders)}. Machines: ${machineList(ctx.machines)}.`,
    "Reply in the owner's language (English, Kannada or a mix).",
  ].join(' ');
}

function tool(name: string, description: string, method: 'GET' | 'POST', path: string, token: string, properties: Record<string, unknown>, required: string[]) {
  return {
    name,
    description,
    method,
    url: `${env().PUBLIC_API_URL}${path}`,
    headers: { 'x-call-token': token, 'content-type': 'application/json' },
    parameters: { type: 'object', properties, required },
  };
}

export function supervisorTools(token: string) {
  const orderId = { type: 'string', enum: [...ORDER_IDS], description: 'Order number, digits only, e.g. "482"' };
  return [
    tool('log_progress', 'Log the TOTAL pieces finished so far for an order. Call only after the caller confirms the numbers.', 'POST', '/tools/log-progress', token,
      { order_id: orderId, qty_done_total: { type: 'integer', minimum: 0, description: 'total pieces finished so far for this order' }, note: { type: 'string', description: 'Short note, optional' } },
      ['order_id', 'qty_done_total']),
    tool('report_issue', 'Report a machine problem or breakdown.', 'POST', '/tools/report-issue', token,
      {
        machine_id: { type: 'string', enum: [...MACHINE_IDS], description: 'Machine id, e.g. "M-02"' },
        description: { type: 'string', description: 'What is wrong, in a few words' },
        severity: { type: 'string', enum: ['low', 'medium', 'high'], description: 'high if the machine has stopped' },
        order_id: { ...orderId, description: 'Affected order, optional' },
      },
      ['machine_id', 'description', 'severity']),
    tool('get_order_status', 'Get the current progress and forecast for an order.', 'GET', '/tools/order-status/{order_id}', token,
      { order_id: { ...orderId, location: 'path' } }, ['order_id']),
  ];
}

export function ownerTools(token: string) {
  return [
    tool('get_at_risk_orders', 'List orders at risk with the latest brief and recommended fix.', 'GET', '/tools/at-risk', token, {}, []),
    tool('approve_action', 'Approve a recovery action for an order after the owner says yes.', 'POST', '/tools/approve-action', token,
      {
        order_id: { type: 'string', enum: [...ORDER_IDS], description: 'Order number, digits only' },
        action: { type: 'string', enum: ['overtime', 'move_machine', 'split_batch', 'notify_buyer'] },
      },
      ['order_id', 'action']),
  ];
}

export const VAD_CONFIG = {
  min_silence_duration: 0.55,
  activation_threshold: 0.6,
  min_speech_duration: 0.05,
  prefix_padding_duration: 0.5,
  min_endpointing_delay: 0.3,
  max_endpointing_delay: 1.5,
  min_interruption_duration: 0.5,
  min_interruption_words: 0,
  resume_false_interruption: true,
  false_interruption_timeout: 0.9,
} as const;

export function buildAgentConfig(ctx: AgentContext) {
  const e = env();
  return {
    system_prompt: ctx.role === 'supervisor' ? supervisorPrompt(ctx) : ownerPrompt(ctx),
    model_type: 'standard',
    first_message: ctx.firstMessage,
    uninterruptible_greeting: false,
    stt_config: { provider: 'sarvam', config: { model: 'saaras:v3', language: 'unknown' } },
    llm_config: { provider: 'inference', config: { model: 'openai/gpt-5.4-mini', temperature: 0.3 } },
    tts_config: { provider: 'sarvam', config: { model: 'bulbul:v3', target_language_code: 'en-IN', speaker: 'shubh' } },
    tools: ctx.role === 'supervisor' ? supervisorTools(ctx.callToken) : ownerTools(ctx.callToken),
    vad_config: VAD_CONFIG,
    call_event_webhook: {
      webhook_url: `${e.PUBLIC_API_URL}/hk/events?k=${encodeURIComponent(e.WEBHOOK_SECRET)}`,
      call_events: ['room_started', 'room_finished', 'participant_joined', 'participant_left'],
    },
  };
}
