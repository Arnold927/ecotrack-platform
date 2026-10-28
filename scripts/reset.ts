import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { pool, db } from '../src/db';
import { sql } from 'drizzle-orm';

/** Development only: drops everything, rebuilds the schema and applies migrations. */
async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('Refusing to reset a production database.');
  await db.execute(sql`drop schema if exists public cascade`);
  await db.execute(sql`drop schema if exists drizzle cascade`);
  await db.execute(sql`create schema public`);
  await migrate(db, { migrationsFolder: './drizzle' });
  console.log('database reset and migrated');
  await pool.end();
}
main().catch((e) => { console.error(e); process.exit(1); });
