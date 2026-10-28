import 'server-only';
import { and, eq, inArray } from 'drizzle-orm';
import { t, type Tx } from '@/db';
import { UserError } from '../errors';

export const CHART: { code: string; name: string; type: 'asset' | 'liability' | 'equity' | 'income' | 'expense' }[] = [
  { code: '1000', name: 'Cash on hand', type: 'asset' }, { code: '1010', name: 'M-Pesa and bank', type: 'asset' },
  { code: '1100', name: 'Accounts receivable', type: 'asset' }, { code: '1200', name: 'Staff advances', type: 'asset' }, { code: '1500', name: 'Vehicles and equipment', type: 'asset' },
  { code: '2000', name: 'Accounts payable', type: 'liability' }, { code: '2100', name: 'VAT payable', type: 'liability' },
  { code: '2200', name: 'PAYE payable', type: 'liability' }, { code: '2210', name: 'NSSF payable', type: 'liability' },
  { code: '2220', name: 'SHIF payable', type: 'liability' }, { code: '2230', name: 'Housing levy payable', type: 'liability' },
  { code: '2300', name: 'Salaries payable', type: 'liability' }, { code: '3000', name: "Owner's equity", type: 'equity' },
  { code: '4000', name: 'Service revenue', type: 'income' }, { code: '4100', name: 'Material sales', type: 'income' },
  { code: '4200', name: 'Licence, fee and penalty income', type: 'income' },
  { code: '5000', name: 'Fuel', type: 'expense' }, { code: '5010', name: 'Vehicle maintenance and repairs', type: 'expense' },
  { code: '5020', name: 'Vehicle insurance and permits', type: 'expense' }, { code: '5100', name: 'Salaries and wages', type: 'expense' },
  { code: '5110', name: 'Employer statutory contributions', type: 'expense' }, { code: '5200', name: 'Rent and utilities', type: 'expense' },
  { code: '5300', name: 'Other operating expenses', type: 'expense' },
];

/** Creates the standard chart of accounts for an organisation the first time it posts. */
export async function ensureAccounts(tx: Tx, orgId: string) {
  const have = await tx.select().from(t.accounts).where(eq(t.accounts.orgId, orgId));
  const present = new Set(have.map((a) => a.code));
  const missing = CHART.filter((c) => !present.has(c.code));
  const added = missing.length ? await tx.insert(t.accounts).values(missing.map((c) => ({ orgId, ...c }))).returning() : [];
  return new Map([...have, ...added].map((a) => [a.code, a.id]));
}

export type PostLine = { code: string; debit?: number; credit?: number };
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Posts a balanced journal entry. Unbalanced entries are refused, so the books cannot drift. */
export async function post(tx: Tx, p: { orgId: string; date?: Date; memo: string; source: string; sourceId?: string; userId?: string | null; lines: PostLine[] }) {
  const lines = p.lines.filter((l) => (l.debit ?? 0) !== 0 || (l.credit ?? 0) !== 0);
  const dr = r2(lines.reduce((a, l) => a + (l.debit ?? 0), 0)), cr = r2(lines.reduce((a, l) => a + (l.credit ?? 0), 0));
  if (!lines.length || dr !== cr) throw new UserError(`Journal entry does not balance (debits ${dr}, credits ${cr}).`);
  const acct = await ensureAccounts(tx, p.orgId);
  const [e] = await tx.insert(t.journalEntries).values({
    orgId: p.orgId, entryDate: (p.date ?? new Date()).toISOString().slice(0, 10), memo: p.memo, source: p.source, sourceId: p.sourceId ?? null, createdBy: p.userId ?? null,
  }).returning();
  await tx.insert(t.journalLines).values(lines.map((l) => {
    const id = acct.get(l.code); if (!id) throw new UserError(`Unknown account ${l.code}.`);
    return { entryId: e.id, accountId: id, debit: r2(l.debit ?? 0), credit: r2(l.credit ?? 0) };
  }));
  return e;
}

/** Trial balance for an organisation up to a date. */
export async function trialBalance(tx: Pick<Tx, 'select'>, orgId: string, upTo?: string) {
  const accts = await tx.select().from(t.accounts).where(eq(t.accounts.orgId, orgId));
  if (!accts.length) return [];
  const lines = await tx.select({ accountId: t.journalLines.accountId, debit: t.journalLines.debit, credit: t.journalLines.credit, date: t.journalEntries.entryDate })
    .from(t.journalLines).innerJoin(t.journalEntries, eq(t.journalEntries.id, t.journalLines.entryId))
    .where(and(eq(t.journalEntries.orgId, orgId), inArray(t.journalLines.accountId, accts.map((a) => a.id))));
  const sums = new Map<string, { d: number; c: number }>();
  for (const l of lines) { if (upTo && l.date > upTo) continue; const s = sums.get(l.accountId) ?? { d: 0, c: 0 }; s.d += l.debit; s.c += l.credit; sums.set(l.accountId, s); }
  return accts.sort((a, b) => a.code.localeCompare(b.code)).map((a) => { const s = sums.get(a.id) ?? { d: 0, c: 0 }; return { ...a, debit: r2(s.d), credit: r2(s.c), balance: r2(['asset', 'expense'].includes(a.type) ? s.d - s.c : s.c - s.d) }; });
}
