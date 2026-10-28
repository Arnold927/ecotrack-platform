import { describe, it, expect } from 'vitest';
import { eq } from 'drizzle-orm';
import { db, t } from '@/db';
import type { SessionUser } from '@/server/auth/session';
import { collectionsList, collectionsSummary, manifestsList, batchesList, invoicesList, invoicesSummary, journalList, auditList, EXPORTS } from '@/server/lists';
import { parseListParams, listQuery } from '@/lib/list-params';

async function as(email: string): Promise<SessionUser> {
  const [r] = await db.select({ u: t.users, o: t.organizations }).from(t.users).leftJoin(t.organizations, eq(t.organizations.id, t.users.orgId)).where(eq(t.users.email, email));
  return { id: r.u.id, name: r.u.name, email: r.u.email, role: r.u.role, orgId: r.u.orgId, orgName: r.o?.name ?? null, orgType: r.o?.type ?? null, points: 0 };
}

describe('list parameters', () => {
  const spec = { filters: ['status'], sorts: ['a', 'b'], sort: 'a' };
  it('drops anything the list does not allow', () => {
    const p = parseListParams({ page: '-3', size: '9999', sort: 'password; drop table', dir: 'sideways', from: '2026-13-45', to: 'yesterday', q: ' x '.repeat(100), f_status: 'open', f_evil: 'x' }, spec);
    expect(p).toMatchObject({ page: 1, size: 25, sort: 'a', dir: 'desc', from: null, to: null });
    expect(p.q.length).toBeLessThanOrEqual(80);
    expect(p.f).toEqual({ status: 'open' });
  });
  it('round-trips a state and leaves defaults out of the URL', () => {
    const p = parseListParams({ page: '3', size: '50', sort: 'b', dir: 'asc', q: 'diesel', from: '2026-10-01', f_status: 'paid' }, spec);
    expect(p).toMatchObject({ page: 3, size: 50, sort: 'b', dir: 'asc', q: 'diesel', from: '2026-10-01' });
    expect(listQuery(parseListParams({}, spec), { sort: 'a', dir: 'desc' })).toBe('');
    expect(parseListParams(Object.fromEntries(new URLSearchParams(listQuery(p, { sort: 'a', dir: 'desc' }))), spec)).toEqual(p);
  });
});

describe('server-driven lists', () => {
  it('pages, counts and totals agree with each other', async () => {
    const admin = await as('administrator@ecotrack.test');
    const one = await collectionsList(admin, { size: '10' });
    const every = await collectionsList(admin, {}, { all: true });
    expect(one.state.total).toBe(every.rows.length);
    expect(one.state.total).toBe(one.state.unfiltered);
    expect(one.rows.length).toBe(Math.min(10, one.state.total));
    const sum = every.rows.reduce((a, r) => a + Number(r.weightKg), 0);
    expect(one.state.totals!.weightKg).toBeCloseTo(sum, 1);
    if (one.state.total > 10) {
      const two = await collectionsList(admin, { size: '10', page: '2' });
      expect(two.rows.map((r) => r.id)).not.toEqual(one.rows.map((r) => r.id));
      expect(new Set([...one.rows, ...two.rows].map((r) => r.id)).size).toBe(Math.min(20, one.state.total));
    }
  });
  it('narrows by search, filter and date, and says how many matched out of how many', async () => {
    const admin = await as('administrator@ecotrack.test');
    const all = await collectionsList(admin, {}, { all: true });
    const stream = String(all.rows[0].stream);
    const f = await collectionsList(admin, { f_stream: stream }, { all: true });
    expect(f.rows.length).toBeGreaterThan(0);
    expect(f.rows.every((r) => r.stream === stream)).toBe(true);
    const code = String(all.rows[0].code);
    const s = await collectionsList(admin, { q: code.toLowerCase() });
    expect(s.rows.some((r) => r.code === code)).toBe(true);
    expect(s.state.unfiltered).toBe(all.rows.length);
    const none = await collectionsList(admin, { from: '2001-01-01', to: '2001-01-02' });
    expect(none.state.total).toBe(0);
    const wild = await collectionsList(admin, { q: '%' });
    expect(wild.state.total).toBeLessThan(all.rows.length || 1);
  });
  it('sorts on the server and ignores a column it was not given', async () => {
    const admin = await as('administrator@ecotrack.test');
    const up = (await collectionsList(admin, { sort: 'weightKg', dir: 'asc', size: '100' })).rows.map((r) => Number(r.weightKg));
    expect(up).toEqual([...up].sort((a, b) => a - b));
    const odd = await collectionsList(admin, { sort: 'orgId; --', size: '100' });
    expect(odd.params.sort).toBe('collectedAt');
  });
  it('keeps every list inside the caller\'s scope', async () => {
    const [a, b] = await Promise.all([as('administrator@ecotrack.test'), as('greenbelt@ecotrack.test')]);
    const mine = new Set((await collectionsList(a, {}, { all: true })).rows.map((r) => r.id));
    const theirs = (await collectionsList(b, {}, { all: true }).catch(() => ({ rows: [] }))).rows.map((r) => r.id);
    expect(theirs.filter((id) => mine.has(id))).toEqual([]);
    const s = await collectionsSummary(a);
    expect(s.n).toBe(mine.size);
    expect(s.byStream.reduce((x, y) => x + y.kg, 0)).toBeCloseTo(s.kg, 1);
  });
  it('lists manifests and batches, and shows producers only verified recovery', async () => {
    const admin = await as('administrator@ecotrack.test');
    const m = await manifestsList(admin, { size: '10' });
    expect(m.state.total).toBeGreaterThan(0);
    const byStatus = await manifestsList(admin, { f_status: String(m.rows[0].status) }, { all: true });
    expect(byStatus.rows.every((r) => r.status === m.rows[0].status)).toBe(true);
    const producer = await as('producer@ecotrack.test');
    const b = await batchesList(producer, {}, { all: true });
    expect(b.rows.every((r) => r.status === 'verified')).toBe(true);
  });
  it('filters invoices by the computed overdue status and refuses people without finance access', async () => {
    const acc = await as('accountant@ecotrack.test');
    const late = await invoicesList(acc, { f_status: 'overdue' }, { all: true });
    expect(late.rows.every((r) => r.displayStatus === 'overdue')).toBe(true);
    const sum = await invoicesSummary(acc);
    expect(sum.lateN).toBe(late.rows.length);
    const everything = await invoicesList(acc, {}, { all: true });
    expect(everything.rows.length).toBe(everything.state.unfiltered);
    await expect(invoicesList(await as('collector@ecotrack.test'), {})).rejects.toThrow(/permission/);
    expect((await journalList(acc, { size: '10' })).rows.length).toBeLessThanOrEqual(10);
  });
  it('lists the audit trail only for people allowed to read it', async () => {
    const admin = await as('administrator@ecotrack.test');
    const d = await auditList(admin, { size: '10' });
    expect(d.state.total).toBeGreaterThan(0);
    expect(d.rows[0].hash).toHaveLength(10);
    await expect(auditList(await as('collector@ecotrack.test'), {})).rejects.toThrow(/permission/);
  });
  it('exports every column it promises', async () => {
    const admin = await as('administrator@ecotrack.test');
    for (const [kind, src] of Object.entries(EXPORTS)) {
      if (!['collections', 'manifests', 'audit'].includes(kind)) continue;
      const { rows } = await src.run(admin, {}, { all: true });
      expect(rows.length).toBeGreaterThan(0);
      for (const c of src.columns) expect(Object.keys(rows[0]), `${kind}.${c.key}`).toContain(c.key);
    }
  });
});
