/**
 * Sends the reminders that environmental records call for: permits and legal requirements about to expire, documents and risks due
 * for review, training and drills that are due, corrective actions and audit findings past their date, meters that have gone quiet,
 * and handovers nobody has confirmed. It also tells collection companies when a vehicle's NEMA permit, inspection certificate or insurance has expired or
 * is within 30 days of expiring. Each reminder goes to the organisation in the app once, and then in one email digest to the
 * people who manage its records (unless they switched the emails off). Items that are urgent (expired, overdue, or a permit expiring within
 * a week) are also texted, once, to those people who have a mobile number on their account and have not switched texts off. Safe to run every day, from the same scheduler as the other daily jobs.
 *   npm run env:alerts
 */
import { pool } from '../src/db';
import { runEnvAlertEmails, runEnvAlertSms, runEnvAlerts, runFleetAlerts } from '../src/server/env/alerts';

async function main() {
  const sent = await runEnvAlerts();
  console.log(`In-app reminders sent: ${sent}.`);
  const fleet = await runFleetAlerts();
  console.log(`Vehicle paper reminders sent: ${fleet}.`);
  const mail = await runEnvAlertEmails();
  console.log(`Email digests: ${mail.delivered} accepted for ${mail.orgs} ${mail.orgs === 1 ? 'organisation' : 'organisations'} (${mail.items} items).${mail.failed ? ` ${mail.failed} could not be sent and will be tried again tomorrow.` : ''}`);
  const sms = await runEnvAlertSms();
  console.log(`Text messages: ${sms.delivered} accepted for ${sms.orgs} ${sms.orgs === 1 ? 'organisation' : 'organisations'} (${sms.items} urgent items).${sms.failed ? ` ${sms.failed} could not be sent and will be tried again tomorrow.` : ''}`);
  await pool.end();
}
main().catch((e) => { console.error(e); process.exit(1); });
