/** Read model for the dashboard (GET /api/state and SSE "state" events). */
import { db, type AlertRow } from './db.js';
import { now } from './clock.js';
import { FACTORY } from './seed.js';
import { SHIFT_HOURS, shiftStartOf, workingHoursBetween } from './worktime.js';
import { holdForecast } from './options.js';
import { REASONING_LABEL } from './reasoning.js';

export function alertView(a: AlertRow) {
  let options: unknown = [];
  try {
    options = JSON.parse(a.options_json);
  } catch {
    /* stored by us; ignore */
  }
  const { options_json: _o, ...rest } = a;
  return { ...rest, options };
}

export function buildState() {
  const { q } = db();
  const t = now();
  const start = shiftStartOf(t);
  const people = new Map(q.people.all().map((p) => [p.id, p]));
  const machines = q.machines.all();
  const orders = q.orders.all();
  const logs = q.recentLogs.all(200);
  const lastLog = new Map<string, (typeof logs)[number]>();
  for (const l of logs) if (!lastLog.has(l.order_id)) lastLog.set(l.order_id, l);
  const machineStatus = new Map(machines.map((m) => [m.id, m.status]));
  const orderById = new Map(orders.map((o) => [o.id, o]));

  const orderViews = orders.map((o) => {
    const l = lastLog.get(o.id);
    return {
      ...o,
      machine_status: machineStatus.get(o.machine_id) ?? 'running',
      supervisor_name: people.get(o.supervisor_id)?.name ?? '',
      last_update: l ? { at: l.at, by: people.get(l.reported_by)?.name ?? l.reported_by, source: l.source } : null,
      open_alert_id: q.latestOpenAlertForOrder.get(o.id)?.id ?? null,
      /** Forecast shown in the UI: the engine forecast, or the 'hold until repair' projection when stopped. */
      projected_at: o.forecast_at ?? (o.qty_done < o.qty_total ? holdForecast(o, machineStatus.get(o.machine_id) === 'down', t) : null),
    };
  });

  const machineViews = machines.map((m) => {
    const on = orders.filter((o) => o.machine_id === m.id); // already sorted by risk
    const top = on[0];
    return { ...m, order_id: top?.id ?? null, supervisor_name: top ? (people.get(top.supervisor_id)?.name ?? '') : null };
  });

  const since = start.toISOString();
  const lc = q.countLogsSince.get(since) ?? { total: 0, voice: 0 };
  const ic = q.countIssuesSince.get(since) ?? { total: 0, voice: 0 };
  const weekEnd = new Date(start.getTime() + 7 * 86_400_000).toISOString();

  return {
    now: t.toISOString(),
    reasoning: REASONING_LABEL,
    factory: { ...FACTORY, owner: [...people.values()].find((p) => p.role === 'owner')?.name ?? '' },
    shift: { start: since, hours: SHIFT_HOURS, elapsedHours: Math.min(SHIFT_HOURS, Math.max(0, workingHoursBetween(start, t))) },
    orders: orderViews,
    machines: machineViews,
    logs: logs.slice(0, 30).map((l) => ({
      ...l,
      by: people.get(l.reported_by)?.name ?? l.reported_by,
      order_status: orderById.get(l.order_id)?.status ?? 'green',
    })),
    issues: q.issues.all().slice(0, 20).map((i) => ({ ...i, by: i.reported_by ? (people.get(i.reported_by)?.name ?? null) : null })),
    alerts: q.alerts.all().slice(0, 10).map(alertView),
    calls: q.recentCalls.all(5).map(({ token_hash: _t, ...c }) => ({ ...c, person_name: people.get(c.person_id)?.name ?? '' })),
    stats: {
      ordersDueThisWeek: orders.filter((o) => o.due_at < weekEnd).length,
      atRisk: orders.filter((o) => o.status === 'red').length,
      watch: orders.filter((o) => o.status === 'amber').length,
      machinesRunning: machines.filter((m) => m.status === 'running').length,
      machinesTotal: machines.length,
      updatesToday: lc.total + ic.total,
      voiceUpdatesToday: lc.voice + ic.voice,
    },
  };
}

export type State = ReturnType<typeof buildState>;
