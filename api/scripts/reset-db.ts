/** Reset the demo database to the seeded "before the call" state. */
import { db } from '../src/db.js';
import { seedDemo } from '../src/seed.js';
import { now } from '../src/clock.js';

seedDemo(db(), now());
for (const o of db().q.orders.all()) {
  console.log(`#${o.id} ${o.qty_done}/${o.qty_total} ${o.status.padEnd(5)} ${o.risk_reason} forecast=${o.forecast_at} rate=${o.actual_rate.toFixed(1)}/${o.needed_rate?.toFixed(1)}`);
}
