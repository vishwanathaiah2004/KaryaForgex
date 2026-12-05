/**
 * Hey Koala integration (PRD section 9). Server only: the API key never leaves this process.
 */
import { env } from './env.js';
import type { Role } from './security.js';
import type { MachineRow, OrderRow } from './db.js';
import { MACHINE_IDS } from './seed.js';
import { STATUS_WORDS, fmtDateTime } from './format.js';

export type Language = 'en' | 'kn' | 'hi';

export interface WebCallResult {
  token: string;
  room_name: string;
}
export type StartWebCall = (input: { callId: string; role: Role; personId: string; personName: string; language: Language }) => Promise<WebCallResult>;

export class HeyKoalaError extends Error {
  constructor(public readonly status: number) {
    super(`Hey Koala webCall failed (HTTP ${status})`);
  }
}

export const startWebCall: StartWebCall = async ({ callId, role, personId, personName, language }) => {
  const e = env();
  if (!e.HEYKOALA_API_KEY) throw new HeyKoalaError(503);
  const res = await fetch(e.HEYKOALA_WEBCALL_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'X-API-Key': e.HEYKOALA_API_KEY },
    body: JSON.stringify({
      participant_name: personName,
      participant_identity: callId,
      webhook_url: `${e.PUBLIC_API_URL}/hk/webhook?k=${encodeURIComponent(e.WEBHOOK_SECRET)}`,
      metadata: { callId, role, personId, language },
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

/** Sarvam bulbul:v3 target language per caller choice. STT stays "unknown" (auto-detect, code-mixing). */
export const TTS_LANGUAGE: Record<Language, string> = { en: 'en-IN', kn: 'kn-IN', hi: 'hi-IN' };
const LANGUAGE_NAME: Record<Language, string> = { en: 'English', kn: 'Kannada', hi: 'Hindi' };

export const SUPERVISOR_GREETING: Record<Language, string> = {
  en: 'Namaskara! Which order are you updating?',
  kn: 'ನಮಸ್ಕಾರ! ಯಾವ ಆರ್ಡರ್ ಅಪ್‌ಡೇಟ್ ಮಾಡ್ತೀರಾ?',
  hi: 'नमस्ते! किस ऑर्डर का अपडेट देना है?',
};
export const OWNER_GREETING_PREFIX: Record<Language, string> = { en: '', kn: 'ನಮಸ್ಕಾರ ಸರ್. ', hi: 'नमस्ते सर. ' };
export const OWNER_NO_ALERT: Record<Language, string> = {
  en: 'Namaskara sir. All orders are on track right now. Anything you want to check?',
  kn: 'ನಮಸ್ಕಾರ ಸರ್. ಎಲ್ಲಾ ಆರ್ಡರ್‌ಗಳು ಸಮಯಕ್ಕೆ ಸರಿಯಾಗಿವೆ. ಏನಾದರೂ ಚೆಕ್ ಮಾಡಬೇಕಾ?',
  hi: 'नमस्ते सर. सभी ऑर्डर समय पर हैं. कुछ चेक करना है?',
};

export interface AgentContext {
  role: Role;
  language: Language;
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

const CONVERSATION_RULES = [
  'Read every number back and wait for a clear "yes" (haan, howdu, sari, correct) before calling any tool that writes data. If the caller corrects you, repeat the corrected numbers and confirm again.',
  'If the caller says "repeat" (or "matte heli", "phir se bolo"), repeat your last message. If they say "cancel" (or "beda", "rehne do"), drop the pending change, say it is cancelled and ask what next. If they say "bye", "thanks" or "that is all", give a short goodbye.',
  "If a tool returns an error, read its 'say' text and ask again. Never invent order numbers, machines, quantities or dates.",
];

function languageRule(lang: Language): string {
  return `Reply in the caller's language. The caller picked ${LANGUAGE_NAME[lang]}; start in ${LANGUAGE_NAME[lang]} and switch if they switch. Mixed Kannada-English or Hindi-English is normal; say order numbers and quantities as digits.`;
}

export function supervisorPrompt(ctx: AgentContext): string {
  return [
    'You are KaryaAI, a shift assistant on a factory floor. Callers are busy supervisors who may mix English, Kannada and Hindi.',
    'Keep every reply under 15 words.',
    'For each update, get the order number and the TOTAL pieces done so far, repeat the numbers back, and call log_progress only after the caller confirms.',
    'If they mention a stopped machine, confirm the machine and call report_issue (severity high if it has stopped).',
    'If they ask what to do next, call get_my_next_task. For questions about one order, call get_order_status.',
    ...CONVERSATION_RULES,
    `Valid orders: ${orderList(ctx.orders)}.`,
    `Valid machines: ${machineList(ctx.machines)}. "Machine 2" means M-02.`,
    languageRule(ctx.language),
    `The caller is ${ctx.personName}.`,
  ].join(' ');
}

export function ownerPrompt(ctx: AgentContext): string {
  return [
    `You are KaryaAI, calling ${ctx.personName}, the factory owner, about orders that may ship late.`,
    'Keep every reply under 15 words unless reading a brief. Speak plainly with numbers.',
    'Your first message already gave the brief. Use get_at_risk_orders for the list of risky orders and options.',
    'Recovery actions: overtime, move_machine, split_batch, notify_buyer. When the owner clearly approves one, repeat it back ("Approve overtime for 482?"), wait for yes, then call approve_action.',
    'For any other question about the factory, call ask_factory with the question and read the answer.',
    'To add a new order, collect order number, buyer, part, quantity, due date and machine, read ALL six back in one sentence, and call create_order only after a clear yes.',
    ...CONVERSATION_RULES,
    `Orders: ${orderList(ctx.orders)}. Machines: ${machineList(ctx.machines)}.`,
    languageRule(ctx.language),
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

export function supervisorTools(token: string, orderIds: string[]) {
  const orderId = { type: 'string', enum: orderIds, description: 'Order number, digits only, e.g. "482"' };
  return [
    tool('log_progress', 'Log the TOTAL pieces finished so far for an order. Call only after the caller confirms the numbers.', 'POST', '/tools/log-progress', token,
      { order_id: orderId, qty_done_total: { type: 'integer', minimum: 0, description: 'total pieces finished so far for this order' }, note: { type: 'string', description: 'Short note, optional' } },
      ['order_id', 'qty_done_total']),
    tool('report_issue', 'Report a machine problem or breakdown. Call after confirming the machine.', 'POST', '/tools/report-issue', token,
      {
        machine_id: { type: 'string', enum: [...MACHINE_IDS], description: 'Machine id, e.g. "M-02"' },
        description: { type: 'string', description: 'What is wrong, in a few words' },
        severity: { type: 'string', enum: ['low', 'medium', 'high'], description: 'high if the machine has stopped' },
        order_id: { ...orderId, description: 'Affected order, optional' },
      },
      ['machine_id', 'description', 'severity']),
    tool('get_order_status', 'Get the current progress and forecast for an order.', 'GET', '/tools/order-status/{order_id}', token,
      { order_id: { ...orderId, location: 'path' } }, ['order_id']),
    tool('get_my_next_task', "Get the caller's most urgent next task.", 'GET', '/tools/my-next-task', token, {}, []),
  ];
}

export function ownerTools(token: string, orderIds: string[]) {
  return [
    tool('get_at_risk_orders', 'List orders at risk with the latest brief and recommended fix.', 'GET', '/tools/at-risk', token, {}, []),
    tool('approve_action', 'Approve a recovery action for an order after the owner says yes.', 'POST', '/tools/approve-action', token,
      {
        order_id: { type: 'string', enum: orderIds, description: 'Order number, digits only' },
        action: { type: 'string', enum: ['overtime', 'move_machine', 'split_batch', 'notify_buyer'] },
      },
      ['order_id', 'action']),
    tool('ask_factory', 'Answer a question about the factory (orders, machines, progress, people) from live data.', 'POST', '/tools/ask-factory', token,
      { question: { type: 'string', maxLength: 200, description: "The owner's question" } }, ['question']),
    tool('create_order', 'Create a new order after reading all fields back and getting a yes.', 'POST', '/tools/create-order', token,
      {
        order_id: { type: 'string', description: 'New order number, 3-6 digits, must not exist' },
        buyer: { type: 'string' },
        part: { type: 'string' },
        qty_total: { type: 'integer', minimum: 1 },
        due_date: { type: 'string', description: 'Due date as YYYY-MM-DD (17:00 IST that day)' },
        machine_id: { type: 'string', enum: [...MACHINE_IDS] },
      },
      ['order_id', 'buyer', 'part', 'qty_total', 'due_date', 'machine_id']),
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
  const ids = ctx.orders.map((o) => o.id);
  return {
    system_prompt: ctx.role === 'supervisor' ? supervisorPrompt(ctx) : ownerPrompt(ctx),
    model_type: 'standard',
    first_message: ctx.firstMessage,
    uninterruptible_greeting: false,
    stt_config: { provider: 'sarvam', config: { model: 'saaras:v3', language: 'unknown' } },
    llm_config: { provider: 'inference', config: { model: 'openai/gpt-5.4-mini', temperature: 0.3 } },
    tts_config: { provider: 'sarvam', config: { model: 'bulbul:v3', target_language_code: TTS_LANGUAGE[ctx.language], speaker: 'shubh' } },
    tools: ctx.role === 'supervisor' ? supervisorTools(ctx.callToken, ids) : ownerTools(ctx.callToken, ids),
    vad_config: VAD_CONFIG,
    call_event_webhook: {
      webhook_url: `${e.PUBLIC_API_URL}/hk/events?k=${encodeURIComponent(e.WEBHOOK_SECRET)}`,
      call_events: ['room_started', 'room_finished', 'participant_joined', 'participant_left'],
    },
  };
}
