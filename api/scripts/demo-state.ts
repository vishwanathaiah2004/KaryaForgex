/**
 * Rehearsal / QA helper for the dev database (DB_PATH). Usage:
 *   npm run demo -w api -- reset          seed "before the call" state
 *   npm run demo -w api -- after-call     + Ravi's update (482 -> 300, M-02 down) + LLM alert
 *   npm run demo -w api -- after-approve  + owner approves overtime
 * A running API reads the same SQLite file; refresh the page (SSE only pushes changes made by the API process).
 */
import { db } from '../src/db.js';
import { seedDemo } from '../src/seed.js';
import { now } from '../src/clock.js';
import { logProgress, reportIssue, approveAction, hooks } from '../src/service.js';
import { generateAlert } from '../src/alerts.js';

const mode = process.argv[2] ?? 'reset';
hooks.onWorsened = () => {};
seedDemo(db(), now());
if (mode === 'after-call' || mode === 'after-approve') {
  logProgress({ orderId: '482', qty: 300, personId: 'p-ravi', callId: null, note: '482 mooru nooru aaytu, machine 2 down', lang: 'KN+EN' });
  db().raw.prepare("UPDATE progress_logs SET source = 'voice' WHERE id = (SELECT MAX(id) FROM progress_logs)").run();
  reportIssue({ machineId: 'M-02', description: 'spindle bearing seized', severity: 'high', orderId: '482', personId: 'p-ravi', callId: null });
  const id = await generateAlert('482');
  const a = db().q.alert.get(id!)!;
  console.log(`alert #${id} source=${a.source}: ${a.headline}`);
}
if (mode === 'after-approve') console.log(approveAction('482', 'overtime', null));
console.log(`mode=${mode} done`);
