/** Dev aid: print recovery options for #482 after the demo update (in-memory DB). */
export {};
process.env.DB_PATH = ':memory:';
const { db } = await import('../src/db.js');
const { seedDemo } = await import('../src/seed.js');
const { now } = await import('../src/clock.js');
const { logProgress, reportIssue } = await import('../src/service.js');
const { computeOptions } = await import('../src/options.js');
const { fmtDateTime } = await import('../src/format.js');
seedDemo(db(), now());
logProgress({ orderId: '482', qty: 300, personId: 'p-ravi', callId: null, note: null });
reportIssue({ machineId: 'M-02', description: 'machine 2 down', severity: 'high', orderId: '482', personId: 'p-ravi', callId: null });
const { q } = db();
for (const x of computeOptions(q.order.get('482')!, q.machines.all(), q.orders.all(), now())) {
  console.log(`${x.recommended ? '*' : ' '} ${x.action.padEnd(13)} ${x.label.padEnd(40)} ${x.forecast_at ? fmtDateTime(x.forecast_at) : '-'} ${x.status} Rs${x.cost_inr}`);
}
