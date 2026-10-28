import 'server-only';
import { and, desc, eq, sql } from 'drizzle-orm';
import { db, t } from '@/db';
import { ensure } from '../auth/guard';
import type { SessionUser } from '../auth/session';
import { UserError } from '../errors';
import { trialBalance } from './ledger';
import { ageBucket, AGE_LABEL, r2, type AgeBucket } from '@/domain/finance';

function orgOf(u: SessionUser) { if (!u.orgId) throw new UserError('Open this page from an organisation account.'); return u.orgId; }

/** Income statement, balance sheet and ageing for one organisation, straight from the ledger. */
export async function financeSummary(user: SessionUser, opts: { from?: string; to?: string } = {}) {
  ensure(user, 'finance:read');
  const orgId = orgOf(user);
  const tb = await trialBalance(db, orgId, opts.to);
  const income = tb.filter((a) => a.type === 'income' && a.balance !== 0), expense = tb.filter((a) => a.type === 'expense' && a.balance !== 0);
  const revenue = r2(income.reduce((a, x) => a + x.balance, 0)), costs = r2(expense.reduce((a, x) => a + x.balance, 0));
  const assets = tb.filter((a) => a.type === 'asset' && a.balance !== 0), liabilities = tb.filter((a) => a.type === 'liability' && a.balance !== 0), equity = tb.filter((a) => a.type === 'equity' && a.balance !== 0);
  const totalAssets = r2(assets.reduce((a, x) => a + x.balance, 0)), totalLiab = r2(liabilities.reduce((a, x) => a + x.balance, 0)), totalEq = r2(equity.reduce((a, x) => a + x.balance, 0));
  const open = await db.select().from(t.invoices).where(and(eq(t.invoices.orgId, orgId), sql`${t.invoices.status} in ('sent','partially_paid')`));
  const ageing = new Map<AgeBucket, { count: number; amount: number }>();
  for (const i of open) { const b = ageBucket(i.dueDate); const x = ageing.get(b) ?? { count: 0, amount: 0 }; x.count++; x.amount = r2(x.amount + i.total - i.amountPaid); ageing.set(b, x); }
  const bucketOrder: AgeBucket[] = ['current', 'd1_30', 'd31_60', 'd61_90', 'd90_plus'];
  const cash = r2(tb.filter((a) => ['1000', '1010'].includes(a.code)).reduce((a, x) => a + x.balance, 0));
  const [pay] = await db.select({ payable: sql<number>`coalesce(sum(${t.bills.amount}),0)::float`, n: sql<number>`count(*)::int` }).from(t.bills).where(and(eq(t.bills.orgId, orgId), sql`${t.bills.status} in ('pending','approved_l1','approved')`));
  return {
    tb, income, expense, revenue, costs, profit: r2(revenue - costs),
    assets, liabilities, equity, totalAssets, totalLiab, totalEq: r2(totalEq + revenue - costs),
    balanced: Math.abs(r2(totalAssets - totalLiab - (totalEq + revenue - costs))) < 0.01,
    ageing: bucketOrder.map((b) => ({ bucket: b, label: AGE_LABEL[b], ...(ageing.get(b) ?? { count: 0, amount: 0 }) })),
    receivable: r2(open.reduce((a, i) => a + i.total - i.amountPaid, 0)), cash, billsDue: pay.payable, billsOpen: pay.n,
  };
}

export async function monthlyRevenue(user: SessionUser, months = 8) {
  ensure(user, 'finance:read');
  const orgId = orgOf(user);
  const rows = await db.execute<{ m: string; income: number; expense: number }>(sql`
    select to_char(date_trunc('month', e.entry_date), 'YYYY-MM') as m,
      coalesce(sum(case when a.type='income' then l.credit - l.debit else 0 end),0)::float as income,
      coalesce(sum(case when a.type='expense' then l.debit - l.credit else 0 end),0)::float as expense
    from journal_lines l join journal_entries e on e.id=l.entry_id join accounts a on a.id=l.account_id
    where e.org_id=${orgId} and e.entry_date >= (date_trunc('month', current_date) - ${months - 1} * interval '1 month')
    group by 1 order by 1`);
  return rows.rows;
}

export async function ledgerEntries(user: SessionUser, limit = 200) {
  ensure(user, 'finance:read');
  const orgId = orgOf(user);
  return db.select({ id: t.journalEntries.id, date: t.journalEntries.entryDate, memo: t.journalEntries.memo, source: t.journalEntries.source, debit: sql<number>`coalesce(sum(${t.journalLines.debit}),0)::float` })
    .from(t.journalEntries).innerJoin(t.journalLines, eq(t.journalLines.entryId, t.journalEntries.id)).where(eq(t.journalEntries.orgId, orgId))
    .groupBy(t.journalEntries.id).orderBy(desc(t.journalEntries.entryDate), desc(t.journalEntries.createdAt)).limit(limit);
}

export async function invoiceList(user: SessionUser) {
  ensure(user, 'finance:read');
  const orgId = orgOf(user);
  const rows = await db.select().from(t.invoices).where(eq(t.invoices.orgId, orgId)).orderBy(desc(t.invoices.issueDate), desc(t.invoices.number));
  const today = new Date().toISOString().slice(0, 10);
  return rows.map((i) => ({ ...i, owed: r2(i.total - i.amountPaid), displayStatus: ['sent', 'partially_paid'].includes(i.status) && i.dueDate < today ? 'overdue' : i.status }));
}
