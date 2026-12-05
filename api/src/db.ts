/**
 * SQLite via better-sqlite3. Schema follows PRD section 7 plus a few columns needed by the
 * approve-action plan (rate_override, overtime_*) and the UI (notes, language tags, snapshot rates).
 * All SQL goes through prepared statements defined here.
 */
import Database from 'better-sqlite3';
import { env } from './env.js';
import type { RiskStatus } from './risk.js';

export interface MachineRow { id: string; name: string; status: 'running' | 'down'; down_reason: string | null; down_since: string | null }
export interface PersonRow { id: string; name: string; role: 'supervisor' | 'owner' }
export interface OrderRow {
  id: string; buyer: string; part: string; qty_total: number; qty_done: number; qty_at_shift_start: number;
  machine_id: string; supervisor_id: string; due_at: string; status: RiskStatus; forecast_at: string | null; risk_reason: string | null;
  actual_rate: number; needed_rate: number | null; risk_at: string | null;
  rate_override: number | null; overtime_hours: number; overtime_date: string | null;
}
export interface ProgressLogRow { id: number; order_id: string; qty_done_total: number; delta: number; reported_by: string; at: string; source: 'voice' | 'manual'; note: string | null; lang: string | null; call_id: string | null }
export interface IssueRow { id: number; machine_id: string; order_id: string | null; description: string; severity: 'low' | 'medium' | 'high'; at: string; resolved: number; reported_by: string | null; call_id: string | null }
export interface AlertRow {
  id: number; order_id: string; level: RiskStatus; headline: string; cause: string; recommendation: string; recommended_action: string;
  options_json: string; spoken_brief: string; source: 'llm' | 'template'; created_at: string; decision: string | null; decided_at: string | null; decided_call_id: string | null;
}
export interface CallRow { id: string; role: 'supervisor' | 'owner'; person_id: string; room_name: string | null; language: 'en' | 'kn' | 'hi'; token_hash: string; started_at: string; ended_at: string | null; summary: string | null; summary_json: string | null }
export interface TranscriptRow { id: number; call_id: string; speaker: 'agent' | 'user'; text: string; at: string; segment_id: string | null }

const SCHEMA = `
CREATE TABLE IF NOT EXISTS machines(
  id TEXT PRIMARY KEY, name TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('running','down')), down_reason TEXT, down_since TEXT);
CREATE TABLE IF NOT EXISTS people(
  id TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('supervisor','owner')));
CREATE TABLE IF NOT EXISTS orders(
  id TEXT PRIMARY KEY, buyer TEXT NOT NULL, part TEXT NOT NULL,
  qty_total INTEGER NOT NULL CHECK(qty_total > 0), qty_done INTEGER NOT NULL CHECK(qty_done >= 0),
  qty_at_shift_start INTEGER NOT NULL, machine_id TEXT NOT NULL REFERENCES machines(id),
  supervisor_id TEXT NOT NULL REFERENCES people(id), due_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'green' CHECK(status IN ('green','amber','red')), forecast_at TEXT, risk_reason TEXT,
  actual_rate REAL NOT NULL DEFAULT 0, needed_rate REAL, risk_at TEXT,
  rate_override REAL, overtime_hours REAL NOT NULL DEFAULT 0, overtime_date TEXT,
  CHECK(qty_done <= qty_total));
CREATE TABLE IF NOT EXISTS progress_logs(
  id INTEGER PRIMARY KEY, order_id TEXT NOT NULL REFERENCES orders(id), qty_done_total INTEGER NOT NULL,
  delta INTEGER NOT NULL, reported_by TEXT NOT NULL, at TEXT NOT NULL,
  source TEXT NOT NULL CHECK(source IN ('voice','manual')), note TEXT, lang TEXT, call_id TEXT);
CREATE TABLE IF NOT EXISTS issues(
  id INTEGER PRIMARY KEY, machine_id TEXT NOT NULL REFERENCES machines(id), order_id TEXT, description TEXT NOT NULL,
  severity TEXT NOT NULL CHECK(severity IN ('low','medium','high')), at TEXT NOT NULL, resolved INTEGER NOT NULL DEFAULT 0,
  reported_by TEXT, call_id TEXT);
CREATE TABLE IF NOT EXISTS alerts(
  id INTEGER PRIMARY KEY, order_id TEXT NOT NULL REFERENCES orders(id), level TEXT NOT NULL, headline TEXT NOT NULL,
  cause TEXT NOT NULL, recommendation TEXT NOT NULL, recommended_action TEXT NOT NULL, options_json TEXT NOT NULL,
  spoken_brief TEXT NOT NULL, source TEXT NOT NULL CHECK(source IN ('llm','template')), created_at TEXT NOT NULL,
  decision TEXT, decided_at TEXT, decided_call_id TEXT);
CREATE TABLE IF NOT EXISTS calls(
  id TEXT PRIMARY KEY, role TEXT NOT NULL CHECK(role IN ('supervisor','owner')), person_id TEXT NOT NULL,
  room_name TEXT, language TEXT NOT NULL DEFAULT 'en', token_hash TEXT NOT NULL, started_at TEXT NOT NULL, created_ms INTEGER NOT NULL,
  ended_at TEXT, summary TEXT, summary_json TEXT);
CREATE TABLE IF NOT EXISTS transcripts(
  id INTEGER PRIMARY KEY, call_id TEXT NOT NULL REFERENCES calls(id),
  speaker TEXT NOT NULL CHECK(speaker IN ('agent','user')), text TEXT NOT NULL, at TEXT NOT NULL, segment_id TEXT,
  UNIQUE(call_id, segment_id));
CREATE INDEX IF NOT EXISTS idx_logs_order ON progress_logs(order_id, id);
CREATE INDEX IF NOT EXISTS idx_alerts_order ON alerts(order_id, id);
CREATE INDEX IF NOT EXISTS idx_tx_call ON transcripts(call_id, id);
`;

function prepare(db: Database.Database) {
  return {
    machines: db.prepare<[], MachineRow>('SELECT * FROM machines ORDER BY id'),
    machine: db.prepare<[string], MachineRow>('SELECT * FROM machines WHERE id = ?'),
    setMachineDown: db.prepare<[string, string, string]>(
      "UPDATE machines SET status = 'down', down_reason = ?, down_since = ? WHERE id = ?"),
    people: db.prepare<[], PersonRow>('SELECT * FROM people ORDER BY role DESC, name'),
    person: db.prepare<[string], PersonRow>('SELECT * FROM people WHERE id = ?'),
    orders: db.prepare<[], OrderRow>(
      "SELECT * FROM orders ORDER BY CASE status WHEN 'red' THEN 0 WHEN 'amber' THEN 1 ELSE 2 END, due_at, id"),
    order: db.prepare<[string], OrderRow>('SELECT * FROM orders WHERE id = ?'),
    orderIds: db.prepare<[], { id: string }>('SELECT id FROM orders ORDER BY id'),
    insertOrder: db.prepare<{ id: string; buyer: string; part: string; qty_total: number; machine_id: string; supervisor_id: string; due_at: string; rate_override: number }>(
      'INSERT INTO orders(id, buyer, part, qty_total, qty_done, qty_at_shift_start, machine_id, supervisor_id, due_at, rate_override) VALUES (@id, @buyer, @part, @qty_total, 0, 0, @machine_id, @supervisor_id, @due_at, @rate_override)'),
    ordersOnMachine: db.prepare<[string], OrderRow>('SELECT * FROM orders WHERE machine_id = ?'),
    setQty: db.prepare<[number, string]>('UPDATE orders SET qty_done = ? WHERE id = ?'),
    setRisk: db.prepare<{ id: string; status: string; forecast_at: string | null; risk_reason: string; actual_rate: number; needed_rate: number | null; risk_at: string }>(
      'UPDATE orders SET status = @status, forecast_at = @forecast_at, risk_reason = @risk_reason, actual_rate = @actual_rate, needed_rate = @needed_rate, risk_at = @risk_at WHERE id = @id'),
    setPlan: db.prepare<{ id: string; machine_id: string; rate_override: number | null; overtime_hours: number; overtime_date: string | null }>(
      'UPDATE orders SET machine_id = @machine_id, rate_override = @rate_override, overtime_hours = @overtime_hours, overtime_date = @overtime_date WHERE id = @id'),
    insertLog: db.prepare<{ order_id: string; qty_done_total: number; delta: number; reported_by: string; at: string; source: string; note: string | null; lang: string | null; call_id: string | null }>(
      'INSERT INTO progress_logs(order_id, qty_done_total, delta, reported_by, at, source, note, lang, call_id) VALUES (@order_id, @qty_done_total, @delta, @reported_by, @at, @source, @note, @lang, @call_id)'),
    logsForOrder: db.prepare<[string], ProgressLogRow>('SELECT * FROM progress_logs WHERE order_id = ? ORDER BY at, id'),
    recentLogs: db.prepare<[number], ProgressLogRow>('SELECT * FROM progress_logs ORDER BY at DESC, id DESC LIMIT ?'),
    logsForCall: db.prepare<[string], ProgressLogRow>('SELECT * FROM progress_logs WHERE call_id = ? ORDER BY id'),
    countLogsSince: db.prepare<[string], { total: number; voice: number }>(
      "SELECT COUNT(*) AS total, COALESCE(SUM(source = 'voice'), 0) AS voice FROM progress_logs WHERE at >= ?"),
    insertIssue: db.prepare<{ machine_id: string; order_id: string | null; description: string; severity: string; at: string; reported_by: string | null; call_id: string | null }>(
      'INSERT INTO issues(machine_id, order_id, description, severity, at, reported_by, call_id) VALUES (@machine_id, @order_id, @description, @severity, @at, @reported_by, @call_id)'),
    issues: db.prepare<[], IssueRow>('SELECT * FROM issues ORDER BY at DESC, id DESC'),
    issuesForCall: db.prepare<[string], IssueRow>('SELECT * FROM issues WHERE call_id = ? ORDER BY id'),
    countIssuesSince: db.prepare<[string], { total: number; voice: number }>(
      'SELECT COUNT(*) AS total, COALESCE(SUM(call_id IS NOT NULL), 0) AS voice FROM issues WHERE at >= ?'),
    insertAlert: db.prepare<Omit<AlertRow, 'id' | 'decision' | 'decided_at' | 'decided_call_id'>>(
      'INSERT INTO alerts(order_id, level, headline, cause, recommendation, recommended_action, options_json, spoken_brief, source, created_at) VALUES (@order_id, @level, @headline, @cause, @recommendation, @recommended_action, @options_json, @spoken_brief, @source, @created_at)'),
    alert: db.prepare<[number], AlertRow>('SELECT * FROM alerts WHERE id = ?'),
    updateAlertText: db.prepare<{ id: number; headline: string; cause: string; recommendation: string; recommended_action: string; spoken_brief: string; source: string }>(
      'UPDATE alerts SET headline = @headline, cause = @cause, recommendation = @recommendation, recommended_action = @recommended_action, spoken_brief = @spoken_brief, source = @source WHERE id = @id'),
    alerts: db.prepare<[], AlertRow>('SELECT * FROM alerts ORDER BY id DESC'),
    latestOpenAlertForOrder: db.prepare<[string], AlertRow>(
      'SELECT * FROM alerts WHERE order_id = ? AND decision IS NULL ORDER BY id DESC LIMIT 1'),
    latestOpenAlert: db.prepare<[], AlertRow>('SELECT * FROM alerts WHERE decision IS NULL ORDER BY id DESC LIMIT 1'),
    openAlerts: db.prepare<[], AlertRow>('SELECT * FROM alerts WHERE decision IS NULL ORDER BY id DESC'),
    decideAlert: db.prepare<[string, string, string | null, number]>('UPDATE alerts SET decision = ?, decided_at = ?, decided_call_id = ? WHERE id = ?'),
    decisionsForCall: db.prepare<[string], AlertRow>('SELECT * FROM alerts WHERE decided_call_id = ? ORDER BY id'),
    insertCall: db.prepare<{ id: string; role: string; person_id: string; language: string; token_hash: string; started_at: string; created_ms: number }>(
      'INSERT INTO calls(id, role, person_id, language, token_hash, started_at, created_ms) VALUES (@id, @role, @person_id, @language, @token_hash, @started_at, @created_ms)'),
    call: db.prepare<[string], CallRow & { created_ms: number }>('SELECT * FROM calls WHERE id = ?'),
    callByRoom: db.prepare<[string], CallRow & { created_ms: number }>('SELECT * FROM calls WHERE room_name = ?'),
    setCallRoom: db.prepare<[string, string]>('UPDATE calls SET room_name = ? WHERE id = ?'),
    endCall: db.prepare<[string, string]>('UPDATE calls SET ended_at = COALESCE(ended_at, ?) WHERE id = ?'),
    setCallSummary: db.prepare<[string, string, string]>('UPDATE calls SET summary = ?, summary_json = ? WHERE id = ?'),
    recentCalls: db.prepare<[number], CallRow>('SELECT * FROM calls ORDER BY created_ms DESC LIMIT ?'),
    upsertTranscript: db.prepare<{ call_id: string; speaker: string; text: string; at: string; segment_id: string | null }>(
      `INSERT INTO transcripts(call_id, speaker, text, at, segment_id) VALUES (@call_id, @speaker, @text, @at, @segment_id)
       ON CONFLICT(call_id, segment_id) DO UPDATE SET text = excluded.text`),
    transcript: db.prepare<[string], TranscriptRow>('SELECT * FROM transcripts WHERE call_id = ? ORDER BY id'),
    lastUserLine: db.prepare<[string], TranscriptRow>(
      "SELECT * FROM transcripts WHERE call_id = ? AND speaker = 'user' ORDER BY id DESC LIMIT 1"),
  };
}

export type Statements = ReturnType<typeof prepare>;
export interface Db { raw: Database.Database; q: Statements }

let instance: Db | undefined;

export function openDb(path: string): Db {
  const raw = new Database(path);
  raw.pragma('journal_mode = WAL');
  raw.pragma('foreign_keys = ON');
  raw.exec(SCHEMA);
  return { raw, q: prepare(raw) };
}

export function db(): Db {
  instance ??= openDb(env().DB_PATH);
  return instance;
}

/** Tests: swap in a fresh database. */
export function setDb(next: Db): void {
  instance = next;
}
