import { pool, db, t } from '../src/db';
import { audit } from '../src/server/audit';
import { seedReference } from './seed/reference';
import { seedOrgsAndUsers } from './seed/core';
import { seedPilot } from './seed/pilot';
import { seedRegulator } from './seed/regulator';
import { seedEpr } from './seed/epr';
import { seedFinance, seedFleet, seedHr, seedWork } from './seed/business';
import { seedTracking } from './seed/tracking';
import { seedEnvironment } from './seed/environment';
import { DEMO_PASSWORD } from './seed/util';

async function main() {
  const existing = await db.select({ id: t.organizations.id }).from(t.organizations).limit(1);
  if (existing.length) { console.error('Database already has data. Run `npm run db:reset` first.'); process.exit(1); }
  await seedReference();
  const s = await seedOrgsAndUsers();
  await seedPilot(s);
  await seedRegulator(s);
  await seedEpr(s);
  await seedFinance(s);
  await seedFleet(s);
  await seedTracking(s);
  await seedHr(s);
  await seedWork(s);
  await seedEnvironment(s);
  await audit({ action: 'system.seed', entity: 'system', detail: { note: 'Demo data loaded: reference tables, organisations, users and the 8-week Kisauni pilot.' } });
  console.log(`Seeded. Sign in with any *@ecotrack.test address and the password ${DEMO_PASSWORD}`);
  await pool.end();
}
main().catch((e) => { console.error(e); process.exit(1); });
