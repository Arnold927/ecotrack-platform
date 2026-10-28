/**
 * Records today's eco rating and ESG score for every active collection and recycling organisation, so the trend line on the
 * Eco rating page fills in. Run it once a day from cron. See docs/DEPLOYMENT.md.
 *   npm run db:snapshot-ratings
 *   npm run db:snapshot-ratings -- --backfill-weeks 26 --org <organisation id>
 * --backfill-weeks rebuilds weekly readings for the past weeks from time-stamped records, for one organisation (--org) or all of them.
 * Readings already taken on the day are never replaced by a rebuilt one.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { db, pool, t } from '../src/db';
import { reconstruct, snapshotAll, RATED_ORG_TYPES } from '../src/server/ratings';
import { parseArgs } from './_args';

const { values } = parseArgs(process.argv.slice(2));

async function main() {
  const weeks = values['backfill-weeks'] ? Number(values['backfill-weeks']) : 0;
  if (weeks) {
    if (!Number.isInteger(weeks) || weeks < 1 || weeks > 52) { console.error('Give --backfill-weeks as a whole number from 1 to 52.'); process.exit(1); }
    const one = values['org'];
    const orgs = await db.select({ id: t.organizations.id, name: t.organizations.name }).from(t.organizations)
      .where(and(inArray(t.organizations.type, [...RATED_ORG_TYPES]), eq(t.organizations.status, 'active'), one ? eq(t.organizations.id, String(one)) : undefined));
    for (const o of orgs) { const k = await reconstruct(o.id, weeks); console.log(`${o.name}: rebuilt ${k} weekly readings.`); }
  }
  const n = await snapshotAll();
  console.log(`Recorded today's readings for ${n} organisations.`);
  await pool.end();
}
main().catch((e) => { console.error(e); process.exit(1); });
