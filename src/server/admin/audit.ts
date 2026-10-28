import 'server-only';
import { and, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { db, t } from '@/db';
import { ensure } from '../auth/guard';
import { ownOrg } from '../scope';
import { verifyAuditChain, type ChainReport } from '../audit';
import type { SessionUser } from '../auth/session';

export async function auditOverview(user: SessionUser, opts: { q?: string; limit?: number } = {}) {
  ensure(user, 'audit:read');
  const q = opts.q?.trim();
  const where = and(ownOrg(user, t.auditLog.orgId), q ? or(ilike(t.auditLog.action, `%${q}%`), ilike(t.auditLog.entity, `%${q}%`), ilike(t.users.name, `%${q}%`)) : undefined);
  const rows = await db.select({ a: t.auditLog, who: t.users.name }).from(t.auditLog).leftJoin(t.users, eq(t.users.id, t.auditLog.userId)).where(where).orderBy(desc(t.auditLog.seq)).limit(opts.limit ?? 200);
  const [c] = await db.select({ n: sql<number>`count(*)::int` }).from(t.auditLog).where(ownOrg(user, t.auditLog.orgId));
  return { rows: rows.map(({ a, who }) => ({ id: String(a.seq), seq: a.seq, ts: a.ts, who: who ?? 'System', action: a.action, entity: a.entity, ref: a.entityId ?? '', detail: Object.entries(a.detail).filter(([, v]) => v != null && typeof v !== 'object').map(([k, v]) => `${k}: ${v}`).join(', '), hash: a.hash.slice(0, 10) })), total: c.n };
}

export async function verifyChain(user: SessionUser): Promise<ChainReport> {
  ensure(user, 'audit:read');
  return verifyAuditChain();
}
