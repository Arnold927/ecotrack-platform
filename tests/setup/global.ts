import { execSync } from 'node:child_process';

/** Rebuild the test database once per run so every test starts from the same seeded state. */
export default function setup() {
  const env = { ...process.env, DATABASE_URL: 'postgres://ecotrack:ecotrack@localhost:5432/ecotrack_test', SESSION_SECRET: 'test-secret-test-secret-test-secret-123456' };
  execSync('npx tsx scripts/reset.ts', { env, stdio: 'inherit' });
  execSync('npx tsx --conditions=react-server scripts/seed.ts', { env, stdio: 'inherit' });
}
