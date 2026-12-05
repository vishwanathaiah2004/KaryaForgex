/** Mirrors the API read model (api/src/state.ts). */
export type Status = 'green' | 'amber' | 'red';
export type Action = 'overtime' | 'move_machine' | 'split_batch' | 'notify_buyer';
export type Language = 'en' | 'kn' | 'hi';

export interface Order {
  id: string; buyer: string; part: string; qty_total: number; qty_done: number; qty_at_shift_start: number;
  machine_id: string; supervisor_id: string; supervisor_name: string; due_at: string; status: Status;
  forecast_at: string | null; projected_at: string | null; risk_reason: string | null;
  actual_rate: number; needed_rate: number | null; rate_override: number | null; overtime_hours: number;
  machine_status: 'running' | 'down';
  last_update: { at: string; by: string; source: 'voice' | 'manual' } | null;
  open_alert_id: number | null;
}
export interface Machine { id: string; name: string; status: 'running' | 'down'; down_reason: string | null; down_since: string | null; order_id: string | null; supervisor_name: string | null }
export interface Log { id: number; order_id: string; qty_done_total: number; delta: number; by: string; at: string; source: 'voice' | 'manual'; note: string | null; lang: string | null; call_id: string | null; order_status: Status }
export interface Issue { id: number; machine_id: string; order_id: string | null; description: string; severity: 'low' | 'medium' | 'high'; at: string; by: string | null; call_id: string | null }
export interface RecoveryOption { action: Action; label: string; detail: string; machine_id: string; forecast_at: string | null; status: Status; on_time: boolean; cost_inr: number; cost_note: string; recommended: boolean }
export interface Alert {
  id: number; order_id: string; level: Status; headline: string; cause: string; recommendation: string; recommended_action: Action;
  options: RecoveryOption[]; spoken_brief: string; source: 'llm' | 'template'; created_at: string; decision: Action | null; decided_at: string | null;
}
export interface Call { id: string; role: 'supervisor' | 'owner'; person_name: string; language: Language; started_at: string; ended_at: string | null; summary: string | null; summary_json: string | null }
export interface FactoryState {
  now: string; reasoning: string;
  factory: { name: string; location: string; shift: string; owner: string };
  shift: { start: string; hours: number; elapsedHours: number };
  orders: Order[]; machines: Machine[]; logs: Log[]; issues: Issue[]; alerts: Alert[]; calls: Call[];
  stats: { ordersDueThisWeek: number; atRisk: number; watch: number; machinesRunning: number; machinesTotal: number; updatesToday: number; voiceUpdatesToday: number };
}
export interface TranscriptLine { id: string; speaker: 'agent' | 'user'; text: string; final: boolean }
