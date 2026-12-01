/**
 * Sends the reminders that environmental records call for: permits and legal requirements about to expire, documents and risks due
 * for review, training and drills that are due, corrective actions and audit findings past their date, meters that have gone quiet,
 * and handovers nobody has confirmed. Each reminder goes to the organisation in the app once, and then in one email digest to the
 * people who manage its records (unless they switched the emails off). Safe to run every day, from the same scheduler as the other daily jobs.
 *   npm run env:alerts
 */
import { pool } from '../src/db';
import { runEnvAlertEmails, runEnvAlerts } from '../src/server/env/alerts';

async function main() {
  const sent = await runEnvAlerts();
  console.log(`In-app reminders sent: ${sent}.`);
  const mail = await runEnvAlertEmails();
  console.log(`Email digests: ${mail.delivered} accepted for ${mail.orgs} ${mail.orgs === 1 ? 'organisation' : 'organisations'} (${mail.items} items).${mail.failed ? ` ${mail.failed} could not be sent and will be tried again tomorrow.` : ''}`);
  await pool.end();
}
main().catch((e) => { console.error(e); process.exit(1); });
