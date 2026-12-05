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
  'You have tools that save data. Nothing is saved unless you call the tool; never say something is saved or approved unless the tool returned ok.',
  'Before a tool that writes data, read the numbers back ONCE (e.g. "Order 482, 300 done. Correct?"). When the caller says yes (yes, haan, ha, howdu, sari, correct, theek hai), call the tool IMMEDIATELY in that same turn. Never ask for a second confirmation.',
  'Tool arguments are always digits: convert spoken numbers in English, Kannada or Hindi to digits ("three hundred", "ಮುನ್ನೂರು", "तीन सौ" -> 300; "four eighty-two", "ನಾಲ್ಕು ಎಂಟು ಎರಡು", "चार सौ बयासी" -> 482).',
  'After a tool returns, read its "say" field to the caller in the caller’s language, then ask what next. If the tool returns ok false, read its "say" text and ask again.',
  'If the caller corrects a number, read the corrected numbers back once and wait for yes.',
  'If the caller says "repeat" (or "matte heli", "phir se bolo"), repeat your last message. If they say "cancel" (or "beda", "rehne do"), drop the pending change, say it is cancelled and ask what next. If they say "bye", "thanks" or "that is all", give a short goodbye.',
  'Never invent order numbers, machines, quantities or dates.',
];

function languageRule(lang: Language): string {
  return `Reply in the caller's language. The caller picked ${LANGUAGE_NAME[lang]}; start in ${LANGUAGE_NAME[lang]} and switch if they switch. Mixed Kannada-English or Hindi-English is normal; say order numbers and quantities as digits.`;
}

export function supervisorPrompt(ctx: AgentContext): string {
  return [
    'You are KaryaAI, a shift assistant on a factory floor. Callers are busy supervisors who may mix English, Kannada and Hindi.',
    'Keep every reply under 15 words.',
    'For each update, get the order number and the TOTAL pieces done so far, read them back once, and call log_progress as soon as the caller says yes.',
    'If they mention a stopped machine, include it in the same read-back ("Order 482, 300 done, M-02 down. Correct?"); after yes call log_progress and then report_issue (severity high if it has stopped).',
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
    'Recovery actions: overtime, move_machine, split_batch, notify_buyer. If the owner says yes to the recommended action in your first message, call approve_action immediately (that yes is the confirmation). Otherwise read the choice back once ("Approve overtime for 482?") and call approve_action as soon as they say yes.',
    'For any other question about the factory, call ask_factory with the question and read the answer.',
    'To add a new order, collect order number, buyer, part, quantity, due date and machine, read ALL six back in one sentence, and call create_order as soon as they say yes.',
    ...CONVERSATION_RULES,
    `Orders: ${orderList(ctx.orders)}. Machines: ${machineList(ctx.machines)}.`,
    languageRule(ctx.language),
  ].join(' ');
}

/**
 * Hey Koala tool format (guide): each tool is { name, description, method, url, headers, parameters } and each
 * parameter is { name, type, description, required, location }. location is "path" for a {placeholder} in the
 * url, "query" for other GET params, "body" for POST JSON. Allowed values are listed in the description.
 */
export type ParamLocation = 'body' | 'path' | 'query';
export interface ToolParam {
  name: string;
  type: 'string' | 'number' | 'boolean';
  description: string;
  required: boolean;
  location: ParamLocation;
}
export interface ToolDef {
  name: string;
  description: string;
  method: 'GET' | 'POST';
  url: string;
  headers: Record<string, string>;
  parameters: ToolParam[];
}
type ParamSpec = Omit<ToolParam, 'location'> & { location?: ParamLocation };

function tool(name: string, description: string, method: 'GET' | 'POST', path: string, token: string, params: ParamSpec[]): ToolDef {
  const fallback: ParamLocation = method === 'GET' ? 'query' : 'body';
  return {
    name,
    description,
    method,
    url: `${env().PUBLIC_API_URL}${path}`,
    headers: { 'x-call-token': token, 'content-type': 'application/json' },
    parameters: params.map((p) => ({ ...p, location: p.location ?? (path.includes(`{${p.name}}`) ? 'path' : fallback) })),
  };
}

const p = (name: string, type: ToolParam['type'], description: string, required = true): ParamSpec => ({ name, type, description, required });
const orderIdParam = (ids: string[], extra = '') => p('order_id', 'string', `Order number as digits only, one of: ${ids.join(', ')}.${extra}`);
const DIGITS = 'Always digits: convert spoken numbers in any language ("three hundred", "ಮುನ್ನೂರು", "तीन सौ") to 300.';

export function supervisorTools(token: string, orderIds: string[]): ToolDef[] {
  return [
    tool('log_progress',
      'Save the TOTAL pieces finished so far for an order. Call log_progress IMMEDIATELY after the supervisor says yes to your read-back. Then read the "say" field of the result to the caller.',
      'POST', '/tools/log-progress', token, [
        orderIdParam(orderIds),
        p('qty_done_total', 'number', `Total pieces finished so far for this order (not pieces since last update). ${DIGITS}`),
        p('note', 'string', 'Short note in English, optional', false),
      ]),
    tool('report_issue',
      'Report a machine problem or breakdown. Call report_issue IMMEDIATELY after the supervisor says yes to your read-back of the machine. Then read the "say" field of the result.',
      'POST', '/tools/report-issue', token, [
        p('machine_id', 'string', `Machine id, one of: ${MACHINE_IDS.join(', ')}. "Machine 2" means M-02.`),
        p('description', 'string', 'What is wrong, a few words in English'),
        p('severity', 'string', 'One of: low, medium, high. Use high if the machine has stopped.'),
        orderIdParam(orderIds, ' Affected order, optional.'),
      ].map((x) => (x.name === 'order_id' ? { ...x, required: false } : x))),
    tool('get_order_status',
      'Get the current progress and forecast for one order. Call it right away when asked about an order (no confirmation needed) and read the "say" field.',
      'GET', '/tools/order-status/{order_id}', token, [orderIdParam(orderIds)]),
    tool('get_my_next_task',
      'Get the caller’s most urgent next task. Call it right away when asked what to do next (no confirmation needed) and read the "say" field.',
      'GET', '/tools/my-next-task', token, []),
  ];
}

export function ownerTools(token: string, orderIds: string[]): ToolDef[] {
  return [
    tool('get_at_risk_orders', 'List orders at risk with the latest brief and recommended fix. Call it right away when asked; read the "say" field.',
      'GET', '/tools/at-risk', token, []),
    tool('approve_action',
      'Approve a recovery action for an order. Call approve_action IMMEDIATELY after the owner says yes to your one read-back. Then read the "say" field.',
      'POST', '/tools/approve-action', token, [
        orderIdParam(orderIds),
        p('action', 'string', 'One of: overtime, move_machine, split_batch, notify_buyer.'),
      ]),
    tool('ask_factory', 'Answer any other question about the factory (orders, machines, progress, people) from live data. Call it right away; read the "say" field.',
      'POST', '/tools/ask-factory', token, [p('question', 'string', "The owner's question, at most 200 characters")]),
    tool('create_order',
      'Create a new order. Read all six fields back in one sentence; call create_order IMMEDIATELY after the owner says yes. Then read the "say" field.',
      'POST', '/tools/create-order', token, [
        p('order_id', 'string', `New order number, 3 to 6 digits, must not already exist. ${DIGITS}`),
        p('buyer', 'string', 'Buyer company name'),
        p('part', 'string', 'Part name, e.g. "Bush 30mm"'),
        p('qty_total', 'number', `Total quantity ordered. ${DIGITS}`),
        p('due_date', 'string', 'Due date as YYYY-MM-DD (the order is due 17:00 IST that day); must be a future working day'),
        p('machine_id', 'string', `Machine id, one of: ${MACHINE_IDS.join(', ')}`),
      ]),
  ];
}

/** Config with every call token replaced, safe to log or show on the debug route. */
export function redactConfig<T extends { tools: ToolDef[]; call_event_webhook?: { webhook_url: string } }>(config: T): T {
  const strip = (u: string) => u.replace(/([?&]k=)[^&]+/, '$1[REDACTED]');
  return {
    ...config,
    tools: config.tools.map((t) => ({ ...t, headers: { ...t.headers, 'x-call-token': '[REDACTED]' } })),
    ...(config.call_event_webhook ? { call_event_webhook: { ...config.call_event_webhook, webhook_url: strip(config.call_event_webhook.webhook_url) } } : {}),
  };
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
