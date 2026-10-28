/**
 * For someone locked out whose email is not working, or an administrator who lost both phone and recovery codes.
 *
 *   npm run db:recover-account -- --email person@company.co.ke            (new password link)
 *   npm run db:recover-account -- --email person@company.co.ke --reset-2fa (also clears two-step sign-in, to be set up again)
 *
 * Run on the server only. It prints a one-time link and writes to the audit trail.
 */
import { eq } from 'drizzle-orm';
import { db, pool, t } from '../src/db';
import { audit } from '../src/server/audit';
import { randomToken, sha256 } from '../src/server/crypto';
import { parseArgs } from './_args';

async function main() {
  const { values: v, flags } = parseArgs(process.argv.slice(2));
  const email = (v.email ?? '').trim().toLowerCase();
  if (!email) { console.error('Usage: npm run db:recover-account -- --email person@company.co.ke [--reset-2fa]'); process.exit(1); }
  const [u] = await db.select().from(t.users).where(eq(t.users.email, email));
  if (!u) { console.error(`No account for ${email}.`); process.exit(1); }
  await db.update(t.users).set({ failedLogins: 0, lockedUntil: null, ...(flags.has('reset-2fa') ? { totpSecret: null, totpEnabledAt: null, totpLastStep: null, recoveryCodes: [] } : {}) }).where(eq(t.users.id, u.id));
  const token = randomToken();
  await db.insert(t.passwordResets).values({ userId: u.id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + 3600_000) });
  await audit({ orgId: u.orgId, userId: u.id, action: flags.has('reset-2fa') ? 'system.recover_account_2fa' : 'system.recover_account', entity: 'user', entityId: u.id, detail: { via: 'db:recover-account' } });
  const origin = (process.env.APP_URL ?? '').replace(/\/$/, '');
  console.log(`\nAccount unlocked${flags.has('reset-2fa') ? ' and two-step sign-in cleared' : ''} for ${u.name} <${email}>.`);
  console.log(`\nPassword link (valid 1 hour, works once):\n\n  ${origin || '<your site address>'}/reset/${token}\n`);
  await pool.end();
}
main().catch((e) => { console.error(e); process.exit(1); });
