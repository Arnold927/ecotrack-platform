/**
 * Deletes vehicle position records older than a number of days (default 180), so the table does not grow without end.
 *   npm run db:prune-positions -- --days 180
 * Run it from cron once a week. See docs/DEPLOYMENT.md.
 */
import { pool } from '../src/db';
import { prunePositions } from '../src/server/fleet/tracking';
import { parseArgs } from './_args';

const { values } = parseArgs(process.argv.slice(2));
const arg = (k: string) => values[k];

async function main() {
  const days = Number(arg('days') ?? 180);
  if (!Number.isFinite(days) || days < 7) { console.error('Give --days as a number of at least 7.'); process.exit(1); }
  const n = await prunePositions(days);
  console.log(`Removed ${n.toLocaleString('en-KE')} position records older than ${days} days.`);
  await pool.end();
}
main().catch((e) => { console.error(e); process.exit(1); });
