/**
 * Creates the first administrator on a clean database, with none of the demo data.
 *
 *   npm run db:create-admin -- --org "Your Company Ltd" --name "Full Name" --email you@company.co.ke
 *   npm run db:create-admin -- --role platform_admin --name "Full Name" --email you@company.co.ke
 *
 * No password is chosen or printed. The command prints a one-time link (valid 48 hours) where the person picks their own password.
 * Roles that must use two-step sign-in then set it up on their first sign-in.
 * Add --load-reference to also load the starting reference tables (emission factors, regulator fee schedule, EPR rates). Their figures are
 * illustrative: have the regulator's real ones entered before anything is reported or invoiced.
 */
import { and, eq, sql } from 'drizzle-orm';
import { db, pool, t } from '../src/db';
import { audit } from '../src/server/audit';
import { hashPassword, randomToken, sha256 } from '../src/server/crypto';
import { parseArgs } from './_args';
import { seedReference } from './seed/reference';

const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

async function main() {
  const { values: v, flags } = parseArgs(process.argv.slice(2));
  const role = (v.role ?? 'administrator') as 'administrator' | 'platform_admin';
  const email = (v.email ?? '').trim().toLowerCase();
  const name = (v.name ?? '').trim();
  const orgName = (v.org ?? '').trim();
  const problems: string[] = [];
  if (!['administrator', 'platform_admin'].includes(role)) problems.push('--role must be administrator or platform_admin.');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) problems.push('--email must be a valid email address.');
  if (name.length < 2) problems.push('--name is required.');
  if (role === 'administrator' && orgName.length < 2) problems.push('--org is required for an administrator: the name of the company that runs EcoImpact.');
  if (problems.length) { console.error(problems.join('\n')); console.error('\nExample: npm run db:create-admin -- --org "Your Company Ltd" --name "Full Name" --email you@company.co.ke'); process.exit(1); }

  const [dupe] = await db.select({ id: t.users.id }).from(t.users).where(eq(t.users.email, email));
  if (dupe) { console.error(`${email} already has an account. To get back in, use "npm run db:recover-account -- --email ${email}".`); process.exit(1); }

  let orgId: string | null = null;
  if (role === 'administrator') {
    const slug = slugify(orgName).slice(0, 60);
    const [existing] = await db.select().from(t.organizations).where(eq(t.organizations.slug, slug));
    if (existing && existing.type !== 'operator') { console.error(`"${orgName}" already exists as a ${existing.type} organisation. Choose another name.`); process.exit(1); }
    orgId = existing?.id ?? (await db.insert(t.organizations).values({ type: 'operator', name: orgName, slug, county: v.county, phone: v.phone, email }).returning({ id: t.organizations.id }))[0].id;
  }

  // The password is random and never shown: the person sets their own through the link.
  const [u] = await db.insert(t.users).values({ orgId, name, email, phone: v.phone, role, passwordHash: await hashPassword(randomToken(32)) }).returning();
  const token = randomToken();
  await db.insert(t.passwordResets).values({ userId: u.id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + 48 * 3600_000) });
  await audit({ orgId, userId: u.id, action: 'system.first_admin', entity: 'user', entityId: u.id, detail: { role, via: 'db:create-admin' } });

  let loaded = false;
  if (flags.has('load-reference')) {
    const [n] = await db.select({ n: sql<number>`count(*)::int` }).from(t.emissionFactors);
    if (n.n === 0) { await seedReference(); loaded = true; await audit({ action: 'system.reference_loaded', entity: 'system', detail: { note: 'Illustrative starting figures loaded by db:create-admin.' } }); }
  }

  const origin = (process.env.APP_URL ?? '').replace(/\/$/, '');
  console.log(`\nCreated ${role === 'platform_admin' ? 'platform admin' : `administrator for ${orgName}`}: ${name} <${email}>`);
  console.log(`\nOpen this link to choose a password (valid 48 hours, works once):\n\n  ${origin || '<your site address>'}/reset/${token}\n`);
  if (!origin) console.log('APP_URL is not set, so only the path is shown. Put your site address in front of it.\n');
  console.log('After choosing a password, sign in. Administrators and finance roles are then asked to set up two-step sign-in.');
  console.log(loaded ? '\nReference tables loaded. Their figures are ILLUSTRATIVE: replace them with the regulator\'s real figures before reporting or invoicing.' : '\nReference tables were not loaded. Add --load-reference to load the starting emission factors, fee schedule and EPR rates.');
  await pool.end();
}
main().catch((e) => { console.error(e); process.exit(1); });
