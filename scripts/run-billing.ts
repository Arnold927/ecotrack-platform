/**
 * The daily billing job.
 *  1. Monthly drafts. From the 1st it prepares one DRAFT invoice per active client on a plan for the month that has just ended, once per
 *     organisation and month, and tells the finance team (in the app and by email). Nothing is posted to the books or sent to a client until
 *     finance has reviewed, approved and sent it. An organisation can switch this off in Settings.
 *  2. Overdue reminders. Clients with an invoice 7, 14 and 30 days past its due date get a reminder, once at each stage, by email and by text
 *     where they have an address or a mobile number. At 30 days the finance team is told to follow up in person.
 * Safe to run every day, and to run twice in a day.
 *   npm run billing:auto
 */
import { pool } from '../src/db';
import { runAutoBilling } from '../src/server/finance/drafts';
import { runInvoiceReminders } from '../src/server/finance/reminders';

async function main() {
  const b = await runAutoBilling();
  console.log(`Monthly drafts: ${b.drafts} prepared for ${b.orgs} ${b.orgs === 1 ? 'organisation' : 'organisations'}.`);
  const r = await runInvoiceReminders();
  console.log(`Overdue reminders: ${r.reminded} clients reminded (${r.emailed} by email, ${r.texted} by text).`
    + `${r.failed ? ` ${r.failed} messages failed and will be tried again tomorrow.` : ''}${r.noContact ? ` ${r.noContact} invoices have no email or phone to use.` : ''}${r.held ? ` ${r.held} held back after a recent manual reminder.` : ''}${r.escalated ? ` ${r.escalated} sent to finance as 30 days overdue.` : ''}`);
  await pool.end();
}
main().catch((e) => { console.error(e); process.exit(1); });
