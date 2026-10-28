import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import { execSync } from 'node:child_process';
import { eq } from 'drizzle-orm';
import { db, t } from '@/db';
import { unseal, hashPassword, verifyPassword } from '@/server/crypto';
import type { SessionUser } from '@/server/auth/session';
import { beginSetup, setupDetails, confirmSetup, verifySecondStep, disableTwoFactor, regenerateRecoveryCodes, resetTwoFactor, twoFactorStatus } from '@/server/auth/two-factor';
import { requiredRoles, roleRequiresTwoFactor } from '@/server/auth/two-factor-policy';
import { completePasswordReset } from '@/server/auth/service';
import { codeAt, stepAt } from '@/server/auth/totp';

const PW = 'Correct-horse-9';
async function mkUser(email: string, role: 'accountant' | 'producer' | 'administrator', orgId: string | null) {
  const [u] = await db.insert(t.users).values({ orgId, name: email.split('@')[0], email, passwordHash: await hashPassword(PW), role }).returning();
  return u;
}
const secretOf = async (id: string) => unseal((await db.select().from(t.users).where(eq(t.users.id, id)))[0].totpSecret!);
const nowCode = async (id: string, stepOffset = 0) => codeAt(await secretOf(id), stepAt(Date.now()) + stepOffset);
const asAdmin = (u: { id: string; name: string; email: string; orgId: string | null }, orgName: string): SessionUser => ({ id: u.id, name: u.name, email: u.email, role: 'administrator', orgId: u.orgId, orgName, orgType: 'operator', points: 0 });

describe('who must use two-step sign-in', () => {
  it('is nobody by default and in demo mode, and whatever the operator lists', () => {
    expect(requiredRoles({})).toEqual([]);
    expect(requiredRoles({ DEMO_LOGINS: '1', TWO_FACTOR_ROLES: 'administrator' })).toEqual([]);
    expect(requiredRoles({ TWO_FACTOR_ROLES: 'administrator, fleet_manager' })).toEqual(['administrator', 'fleet_manager']);
    expect(requiredRoles({ TWO_FACTOR_ROLES: '' })).toEqual([]);
    expect(requiredRoles({ TWO_FACTOR_ROLES: 'administrator,not_a_role' })).toEqual(['administrator']);
    expect(roleRequiresTwoFactor('accountant', {})).toBe(false);
    expect(roleRequiresTwoFactor('accountant', { TWO_FACTOR_ROLES: 'accountant' })).toBe(true);
    expect(roleRequiresTwoFactor('waste_collector', {})).toBe(false);
  });
});

describe('two-step sign-in', () => {
  let orgA: string, orgB: string;
  beforeAll(async () => {
    orgA = (await db.insert(t.organizations).values({ type: 'operator', name: 'TF Org A', slug: 'tf-org-a' }).returning())[0].id;
    orgB = (await db.insert(t.organizations).values({ type: 'operator', name: 'TF Org B', slug: 'tf-org-b' }).returning())[0].id;
  });
  afterEach(() => { delete process.env.TWO_FACTOR_ROLES; });

  async function enrol(email: string, role: 'accountant' | 'producer' | 'administrator', org: string | null) {
    const u = await mkUser(email, role, org);
    await beginSetup(u.id);
    const codes = await confirmSetup(u.id, await nowCode(u.id), null);
    return { u, codes };
  }

  it('sets up with a QR code and a typed key, and only counts once a real code is entered', async () => {
    const u = await mkUser('tf.setup@x.test', 'producer', orgA);
    expect(await setupDetails(u.id)).toBeNull();
    await beginSetup(u.id);
    const d = (await setupDetails(u.id))!;
    expect(d.qrSvg).toContain('<svg'); expect(d.secret).toMatch(/^[A-Z2-7]{4}( [A-Z2-7]{4}){7}$/);
    expect(d.secret.replace(/ /g, '')).toBe(await secretOf(u.id));
    // a wrong code leaves it off
    await expect(confirmSetup(u.id, '000000', null)).rejects.toThrow(/not right/);
    expect((await twoFactorStatus(u.id)).enabled).toBe(false);
    const codes = await confirmSetup(u.id, await nowCode(u.id), null);
    expect(codes).toHaveLength(10);
    const s = await twoFactorStatus(u.id);
    expect(s.enabled).toBe(true); expect(s.recoveryLeft).toBe(10);
    // the secret and the recovery codes are not stored readably
    const [row] = await db.select().from(t.users).where(eq(t.users.id, u.id));
    expect(row.totpSecret).toMatch(/^v1\./); expect(JSON.stringify(row.recoveryCodes)).not.toContain(codes[0]);
    await expect(beginSetup(u.id)).rejects.toThrow(/already on/);
  });

  it('accepts the code once, then asks for the next one', async () => {
    const { u } = await enrol('tf.replay@x.test', 'producer', orgA);
    // setup consumed this step, so the same code cannot be used again
    expect(await verifySecondStep(u.id, await nowCode(u.id), null)).toMatchObject({ ok: false });
    const next = await nowCode(u.id, 1);
    expect(await verifySecondStep(u.id, next, null)).toMatchObject({ ok: true, usedRecovery: false });
    expect(await verifySecondStep(u.id, next, null)).toMatchObject({ ok: false });
  });

  it('lets a recovery code in once, and tidies how it is typed', async () => {
    const { u, codes } = await enrol('tf.recover@x.test', 'producer', orgA);
    const typed = codes[0].toLowerCase().replace('-', ' ');
    const r = await verifySecondStep(u.id, typed, null);
    expect(r).toMatchObject({ ok: true, usedRecovery: true, recoveryLeft: 9 });
    expect(await verifySecondStep(u.id, codes[0], null)).toMatchObject({ ok: false });
    expect((await twoFactorStatus(u.id)).recoveryLeft).toBe(9);
    // two people typing the same recovery code at once: only one gets in
    const both = await Promise.all([verifySecondStep(u.id, codes[1], null), verifySecondStep(u.id, codes[1], null)]);
    expect(both.filter((x) => x.ok)).toHaveLength(1);
  });

  it('locks after five wrong codes, even for the right one, and says so in the audit trail', async () => {
    const { u } = await enrol('tf.lock@x.test', 'producer', orgA);
    for (let i = 0; i < 4; i++) expect(await verifySecondStep(u.id, '111111', null)).toMatchObject({ ok: false, error: expect.stringMatching(/not right/) });
    expect(await verifySecondStep(u.id, '111111', null)).toMatchObject({ ok: false, error: expect.stringMatching(/Too many/) });
    expect(await verifySecondStep(u.id, await nowCode(u.id, 1), null)).toMatchObject({ ok: false, error: expect.stringMatching(/Too many/) });
    const log = await db.select({ a: t.auditLog.action }).from(t.auditLog).where(eq(t.auditLog.userId, u.id));
    expect(log.map((x) => x.a)).toEqual(expect.arrayContaining(['auth.2fa_enabled', 'auth.2fa_failed', 'auth.locked']));
  });

  it('cannot be turned off by a role that must have it, but can by one that need not', async () => {
    process.env.TWO_FACTOR_ROLES = 'accountant';
    const acc = await enrol('tf.acc@x.test', 'accountant', orgA);
    await expect(disableTwoFactor(acc.u.id, PW, acc.codes[0], null)).rejects.toThrow(/must use two-step/);
    const prod = await enrol('tf.prod@x.test', 'producer', orgA);
    await expect(disableTwoFactor(prod.u.id, 'wrong-password', prod.codes[0], null)).rejects.toThrow(/password is not right/);
    await disableTwoFactor(prod.u.id, PW, prod.codes[0], null);
    expect((await twoFactorStatus(prod.u.id)).enabled).toBe(false);
    const [row] = await db.select().from(t.users).where(eq(t.users.id, prod.u.id));
    expect(row.totpSecret).toBeNull(); expect(row.recoveryCodes).toEqual([]);
  });

  it('makes new recovery codes only for someone who proves who they are, and the old ones stop working', async () => {
    const { u, codes } = await enrol('tf.regen@x.test', 'producer', orgA);
    await expect(regenerateRecoveryCodes(u.id, 'nope', codes[0], null)).rejects.toThrow(/password/);
    const fresh = await regenerateRecoveryCodes(u.id, PW, codes[0], null);
    expect(fresh).toHaveLength(10); expect(fresh.some((c) => codes.includes(c))).toBe(false);
    expect(await verifySecondStep(u.id, codes[1], null)).toMatchObject({ ok: false });
    expect(await verifySecondStep(u.id, fresh[0], null)).toMatchObject({ ok: true });
  });

  it('can be reset by an administrator of the same organisation, and no one else', async () => {
    const boss = asAdmin(await mkUser('tf.boss@x.test', 'administrator', orgA), 'TF Org A');
    const otherBoss = asAdmin(await mkUser('tf.boss2@x.test', 'administrator', orgB), 'TF Org B');
    const { u } = await enrol('tf.lost@x.test', 'producer', orgA);
    await expect(resetTwoFactor(otherBoss, u.id)).rejects.toThrow(/not found/);
    await expect(resetTwoFactor({ ...boss, role: 'producer' }, u.id)).rejects.toThrow(/permission/);
    await expect(resetTwoFactor(boss, boss.id)).rejects.toThrow(/own account/);
    await resetTwoFactor(boss, u.id);
    expect((await twoFactorStatus(u.id)).enabled).toBe(false);
    await expect(resetTwoFactor(boss, u.id)).rejects.toThrow(/not on/);
    const log = await db.select({ a: t.auditLog.action, by: t.auditLog.userId }).from(t.auditLog).where(eq(t.auditLog.entityId, u.id));
    expect(log.find((x) => x.a === 'auth.2fa_reset')?.by).toBe(boss.id);
  });
});

describe('first administrator and account recovery commands', () => {
  const env = { ...process.env, DATABASE_URL: 'postgres://ecotrack:ecotrack@localhost:5432/ecotrack_test', SESSION_SECRET: 'test-secret-test-secret-test-secret-123456', APP_URL: 'https://app.example.co.ke' };
  const run = (script: string, args: string) => { try { return { code: 0, out: execSync(`npx tsx --conditions=react-server scripts/${script}.ts ${args}`, { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) }; } catch (e) { const x = e as { status: number; stderr: string; stdout: string }; return { code: x.status, out: `${x.stdout}${x.stderr}` }; } };

  it('creates an organisation and administrator with a one-time password link and no password shown', async () => {
    const r = run('create-admin', '--org "First Run Waste Ltd" --name "Fiona First" --email fiona@firstrun.test --county Nairobi');
    expect(r.code).toBe(0);
    const token = r.out.match(/reset\/([A-Za-z0-9_-]{20,})/)![1];
    expect(r.out).toContain('https://app.example.co.ke/reset/');
    const [u] = await db.select().from(t.users).where(eq(t.users.email, 'fiona@firstrun.test'));
    expect(u.role).toBe('administrator');
    const [org] = await db.select().from(t.organizations).where(eq(t.organizations.id, u.orgId!));
    expect(org).toMatchObject({ name: 'First Run Waste Ltd', type: 'operator', county: 'Nairobi' });
    // no usable password until the link is used; after that, the person's own works
    expect(await verifyPassword('EcoTrack#2026', u.passwordHash)).toBe(false);
    await completePasswordReset(token, 'My-own-password-77');
    const [after] = await db.select().from(t.users).where(eq(t.users.id, u.id));
    expect(await verifyPassword('My-own-password-77', after.passwordHash)).toBe(true);
    await expect(completePasswordReset(token, 'Another-password-88')).rejects.toThrow(/expired|used/);
    const log = await db.select({ a: t.auditLog.action }).from(t.auditLog).where(eq(t.auditLog.userId, u.id));
    expect(log.map((x) => x.a)).toContain('system.first_admin');
  });

  it('refuses bad input and duplicates, and does not load reference data unless asked', async () => {
    expect(run('create-admin', '--name x').code).toBe(1);
    expect(run('create-admin', '--org "Z Co" --name "Zed" --email not-an-email').out).toMatch(/valid email/);
    expect(run('create-admin', '--org "Another Co" --name "Fiona Again" --email fiona@firstrun.test').out).toMatch(/already has an account/);
    const [recycler] = await db.select().from(t.organizations).where(eq(t.organizations.type, 'recycler')).limit(1);
    expect(run('create-admin', `--org "${recycler.name}" --name "Gee" --email gee@x.test`).out).toMatch(/already exists as a recycler/);
    const r = run('create-admin', '--role platform_admin --name "Pat Platform" --email pat@platform.test');
    expect(r.code).toBe(0);
    const [p] = await db.select().from(t.users).where(eq(t.users.email, 'pat@platform.test'));
    expect(p).toMatchObject({ role: 'platform_admin', orgId: null });
    expect(r.out).toMatch(/Reference tables were not loaded/);
  });

  it('recovers an account: unlocks it, optionally clears two-step, and prints a one-hour link', async () => {
    const [org] = await db.select().from(t.organizations).where(eq(t.organizations.slug, 'first-run-waste-ltd'));
    const u = await mkUser('tf.cli@x.test', 'producer', org.id);
    await beginSetup(u.id); await confirmSetup(u.id, await nowCode(u.id), null);
    await db.update(t.users).set({ failedLogins: 3, lockedUntil: new Date(Date.now() + 600_000) }).where(eq(t.users.id, u.id));
    const r = run('recover-account', '--email tf.cli@x.test --reset-2fa');
    expect(r.code).toBe(0); expect(r.out).toMatch(/reset\/[A-Za-z0-9_-]{20,}/);
    const [after] = await db.select().from(t.users).where(eq(t.users.id, u.id));
    expect(after.lockedUntil).toBeNull(); expect(after.totpEnabledAt).toBeNull(); expect(after.recoveryCodes).toEqual([]);
    expect(run('recover-account', '--email nobody@x.test').code).toBe(1);
  });
});
