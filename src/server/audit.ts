import 'server-only';
import { desc, asc, gt, sql } from 'drizzle-orm';
import { db, t, type Db, type Tx } from '@/db';
import { sha256, stableStringify } from './crypto';

export type AuditInput = {
  orgId?: string | null;
  userId?: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  detail?: Record<string, unknown>;
  ip?: string | null;
  /** Only for loading historical demo data. Real events always use the current time. */
  at?: Date;
};

const GENESIS = '0'.repeat(64);
const LOCK_KEY = 727_001;

export function auditHash(prev: string, ts: Date, a: AuditInput) {
  return sha256([
    prev, ts.toISOString(), a.orgId ?? '', a.userId ?? '', a.action, a.entity, a.entityId ?? '',
    stableStringify(a.detail ?? {}), a.ip ?? '',
  ].join('|'));
}

/** Append one entry to the hash chain. A transaction-scoped advisory lock serialises writers so the chain never forks. */
export async function audit(input: AuditInput, tx?: Tx | Db): Promise<void> {
  const run = async (x: Tx) => {
    await x.execute(sql`select pg_advisory_xact_lock(${LOCK_KEY})`);
    const [last] = await x.select({ hash: t.auditLog.hash }).from(t.auditLog).orderBy(desc(t.auditLog.seq)).limit(1);
    const prev = last?.hash ?? GENESIS;
    const ts = input.at ?? new Date();
    await x.insert(t.auditLog).values({
      ts, prevHash: prev, hash: auditHash(prev, ts, input),
      orgId: input.orgId ?? null, userId: input.userId ?? null, action: input.action, entity: input.entity,
      entityId: input.entityId ?? null, detail: input.detail ?? {}, ip: input.ip ?? null,
    });
  };
  if (tx && 'rollback' in tx) return run(tx as Tx);
  await db.transaction(run);
}

export type ChainReport = { ok: boolean; checked: number; brokenAtSeq?: number; reason?: string };

/** Walk the chain from the start (or a given seq) and recompute every hash. */
export async function verifyAuditChain(batch = 1000): Promise<ChainReport> {
  let prev = GENESIS, checked = 0, cursor = 0;
  for (;;) {
    const rows = await db.select().from(t.auditLog).where(gt(t.auditLog.seq, cursor)).orderBy(asc(t.auditLog.seq)).limit(batch);
    if (!rows.length) break;
    for (const r of rows) {
      if (r.prevHash !== prev) return { ok: false, checked, brokenAtSeq: r.seq, reason: 'previous hash does not match' };
      const expect = auditHash(prev, r.ts, {
        orgId: r.orgId, userId: r.userId, action: r.action, entity: r.entity, entityId: r.entityId, detail: r.detail, ip: r.ip,
      });
      if (expect !== r.hash) return { ok: false, checked, brokenAtSeq: r.seq, reason: 'entry contents were altered' };
      prev = r.hash; checked++; cursor = r.seq;
    }
  }
  return { ok: true, checked };
}
