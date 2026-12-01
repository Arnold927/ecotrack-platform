/**
 * Makes the environmental reports that organisations have scheduled (monthly or annual) for the period that has just ended.
 * Safe to run every day: a report is made once per finished period. Run it from the same scheduler as the other daily jobs.
 *   npm run reports:run-scheduled
 */
import { pool } from '../src/db';
import { runScheduledReports } from '../src/server/env/reports';
import { saveEnvReport } from '../src/server/reports';

async function main() {
  const made = await runScheduledReports(undefined, async (a) => { await saveEnvReport(a); });
  console.log(`Scheduled reports made: ${made}.`);
  await pool.end();
}
main().catch((e) => { console.error(e); process.exit(1); });
