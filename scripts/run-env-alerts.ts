/**
 * Sends the reminders that environmental records call for: permits and legal requirements about to expire, documents and risks due
 * for review, training and drills that are due, corrective actions and audit findings past their date, and meters that have gone quiet.
 * Each reminder is sent once. Safe to run every day, from the same scheduler as the other daily jobs.
 *   npm run env:alerts
 */
import { pool } from '../src/db';
import { runEnvAlerts } from '../src/server/env/alerts';

async function main() {
  const sent = await runEnvAlerts();
  console.log(`Environmental reminders sent: ${sent}.`);
  await pool.end();
}
main().catch((e) => { console.error(e); process.exit(1); });
