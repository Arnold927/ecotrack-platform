import { describe, it, expect } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { db, t } from '@/db';
import { authenticate, createInvite, acceptInvite, startPasswordReset, completePasswordReset, validatePassword } from '@/server/auth/service';
import { verifyAuditChain, audit } from '@/server/audit';
import { hashPassword, verifyPassword } from '@/server/crypto';
import { can, PERMISSIONS, ROLES } from '@/server/rbac';
import { DEMO_PASSWORD } from '../scripts/seed/util';

describe('passwords', () => {
  it('hashes and verifies, rejects wrong passwords and malformed hashes', async () => {
    const h = await hashPassword('correct horse 42');
    expect(h.startsWith('scrypt$')).toBe(true);
    expect(await verifyPassword('correct horse 42', h)).toBe(true);
    expect(await verifyPassword('wrong', h)).toBe(false);
    expect(await verifyPassword('x', 'garbage')).toBe(false);
  });
  it('enforces a minimum policy', () => {
    expect(validatePassword('short1')).toMatch(/10/);
    expect(validatePassword('longlonglong')).toMatch(/numbers/);
    expect(validatePassword('longenough42')).toBeNull();
  });
});

describe('login', () => {
  it('accepts the seeded demo password and rejects a wrong one', async () => {
    expect((await authenticate('Collector@ecotrack.test', DEMO_PASSWORD, null)).ok).toBe(true);
    const bad = await authenticate('collector@ecotrack.test', 'nope-nope-1', null);
    expect(bad.ok).toBe(false);
  });
  it('gives unknown emails the same message as wrong passwords', async () => {
    const r = await authenticate('nobody@ecotrack.test', 'whatever123', null);
    expect(r).toEqual({ ok: false, error: 'Email or password is incorrect.' });
  });
  it('locks the account after five failures, even for the right password', async () => {
    for (let i = 0; i < 5; i++) await authenticate('funder@ecotrack.test', 'wrong-pass-1', null);
    const r = await authenticate('funder@ecotrack.test', DEMO_PASSWORD, null);
    expect(r.ok).toBe(false);
    expect((r as { error: string }).error).toMatch(/Too many attempts/);
    await db.update(t.users).set({ lockedUntil: null }).where(eq(t.users.email, 'funder@ecotrack.test'));
  });
  it('refuses suspended users', async () => {
    await db.update(t.users).set({ status: 'suspended' }).where(eq(t.users.email, 'ngo@ecotrack.test'));
    const r = await authenticate('ngo@ecotrack.test', DEMO_PASSWORD, null);
    expect(r.ok).toBe(false);
    await db.update(t.users).set({ status: 'active' }).where(eq(t.users.email, 'ngo@ecotrack.test'));
  });
});

describe('invites and resets', () => {
  it('invites a user into an organisation with an allowed role, once', async () => {
    const [org] = await db.select().from(t.organizations).where(eq(t.organizations.slug, 'virgin-waste-man-ltd'));
    const [admin] = await db.select().from(t.users).where(eq(t.users.email, 'administrator@ecotrack.test'));
    await expect(createInvite({ orgId: org.id, orgType: 'operator', email: 'x@ecotrack.test', role: 'nema_officer', invitedBy: admin.id })).rejects.toThrow(/cannot be assigned/);
    const token = await createInvite({ orgId: org.id, orgType: 'operator', email: 'New.Hire@ecotrack.test', role: 'waste_collector', invitedBy: admin.id });
    const id = await acceptInvite(token, 'New Hire', 'brand-new-pass-9', null);
    const [u] = await db.select().from(t.users).where(eq(t.users.id, id));
    expect(u.orgId).toBe(org.id);
    expect(u.role).toBe('waste_collector');
    expect(u.email).toBe('new.hire@ecotrack.test');
    await expect(acceptInvite(token, 'Again', 'brand-new-pass-9', null)).rejects.toThrow(/expired or was already used/);
  });
  it('resets a password once and stores only the token hash', async () => {
    const r = await startPasswordReset('resident@ecotrack.test');
    expect(r).not.toBeNull();
    const [row] = await db.select().from(t.passwordResets).where(eq(t.passwordResets.userId, r!.user.id));
    expect(row.tokenHash).not.toBe(r!.token);
    await completePasswordReset(r!.token, 'a-fresh-password-7');
    expect((await authenticate('resident@ecotrack.test', 'a-fresh-password-7', null)).ok).toBe(true);
    await expect(completePasswordReset(r!.token, 'another-pass-77')).rejects.toThrow(/expired or was already used/);
    expect(await startPasswordReset('ghost@ecotrack.test')).toBeNull();
  });
});

describe('audit chain', () => {
  it('verifies after normal activity', async () => {
    const r = await verifyAuditChain();
    expect(r.ok).toBe(true);
    expect(r.checked).toBeGreaterThan(5);
  });
  it('is append-only at the database level', async () => {
    // Drizzle wraps driver errors; the trigger's message is on the cause.
    const causeOf = async (q: ReturnType<typeof sql>) => {
      try { await db.execute(q); } catch (e) { return String((e as { cause?: { message?: string } }).cause?.message ?? e); }
      return 'no error';
    };
    expect(await causeOf(sql`update audit_log set action = 'x' where seq = 1`)).toMatch(/append-only/);
    expect(await causeOf(sql`delete from audit_log where seq = 1`)).toMatch(/append-only/);
    expect(await causeOf(sql`truncate audit_log`)).toMatch(/append-only/);
  });
  it('detects tampering made by bypassing the trigger', async () => {
    await audit({ action: 'test.tamper', entity: 'test', detail: { amount: 100 } });
    await db.execute(sql`alter table audit_log disable trigger audit_log_no_update_delete`);
    try {
      await db.execute(sql`update audit_log set detail = '{"amount": 1}'::jsonb where action = 'test.tamper'`);
      const r = await verifyAuditChain();
      expect(r.ok).toBe(false);
      expect(r.reason).toMatch(/altered/);
      await db.execute(sql`update audit_log set detail = '{"amount": 100}'::jsonb where action = 'test.tamper'`);
    } finally {
      await db.execute(sql`alter table audit_log enable trigger audit_log_no_update_delete`);
    }
    expect((await verifyAuditChain()).ok).toBe(true);
  });
  it('stays linear under concurrent writers', async () => {
    await Promise.all(Array.from({ length: 12 }, (_, i) => audit({ action: 'test.concurrent', entity: 'test', detail: { i } })));
    expect((await verifyAuditChain()).ok).toBe(true);
  });
});

describe('permission matrix', () => {
  it('only references real roles', () => {
    for (const roles of Object.values(PERMISSIONS)) for (const r of roles) expect(ROLES).toContain(r);
  });
  it('keeps money, people and credentials away from field and external roles', () => {
    for (const r of ['waste_collector', 'client_user', 'community_user', 'producer', 'funder', 'ngo_partner'] as const) {
      expect(can(r, 'finance:read')).toBe(false);
      expect(can(r, 'hr:read')).toBe(false);
      expect(can(r, 'users:manage')).toBe(false);
    }
  });
  it('lets only regulators decide licences and only recyclers receive manifests', () => {
    expect(can('nema_officer', 'licensing:decide')).toBe(true);
    expect(can('administrator', 'licensing:decide')).toBe(false);
    expect(can('waste_recycler', 'manifests:receive')).toBe(true);
    expect(can('waste_collector', 'manifests:receive')).toBe(false);
  });
});
