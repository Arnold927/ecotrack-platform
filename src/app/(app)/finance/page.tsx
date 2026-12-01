import Link from 'next/link';
import { requireCan } from '@/server/auth/session';
import { financeSummary, monthlyRevenue } from '@/server/finance/reports';
import { PageHeader, Ledger, Section, Panel } from '@/components/page';
import { unbilledClients } from '@/server/business/clients';
import { draftSummary, monthLabel } from '@/server/finance/drafts';
import { TrendArea } from '@/components/charts';
import { AttentionList, type Attention } from '@/components/attention';
import { fmtKes } from '@/lib/utils';
import { db, t } from '@/db';
import { and, eq, sql } from 'drizzle-orm';

export const metadata = { title: 'Finance' };

function Statement({ title, rows, total, totalLabel }: { title: string; rows: { code: string; name: string; balance: number }[]; total: number; totalLabel: string }) {
  return (
    <Panel padded={false}>
      <h2 className="border-b border-line px-4 py-3 text-xl">{title}</h2>
      <table className="w-full text-sm"><tbody>
        {rows.length === 0 && <tr><td className="px-4 py-6 text-center text-muted">Nothing posted yet.</td></tr>}
        {rows.map((r) => <tr key={r.code} className="border-b border-line last:border-0"><td className="px-4 py-2">{r.name}</td><td className="num whitespace-nowrap px-4 py-2 text-right">{fmtKes(r.balance)}</td></tr>)}
        <tr className="border-t-2 border-ink/80 font-bold"><td className="px-4 py-2.5">{totalLabel}</td><td className="num whitespace-nowrap px-4 py-2.5 text-right">{fmtKes(total)}</td></tr>
      </tbody></table>
    </Panel>
  );
}

export default async function FinancePage() {
  const u = await requireCan('finance:read');
  const [s, months] = await Promise.all([financeSummary(u), monthlyRevenue(u, 8)]);
  const [{ overdue }] = await db.select({ overdue: sql<number>`count(*)::int` }).from(t.invoices).where(and(eq(t.invoices.orgId, u.orgId ?? ''), sql`${t.invoices.status} in ('sent','partially_paid')`, sql`${t.invoices.dueDate} < current_date`));
  const [{ waiting }] = await db.select({ waiting: sql<number>`count(*)::int` }).from(t.bills).where(and(eq(t.bills.orgId, u.orgId ?? ''), sql`${t.bills.status} in ('pending','approved_l1')`));
  const items: Attention[] = [];
  const unbilled = u.orgId ? await unbilledClients(u.orgId) : { period: '', n: 0 };
  const drafts = await draftSummary(u);
  if (drafts.n) items.push({ title: `${drafts.n} draft invoice${drafts.n === 1 ? '' : 's'} ready to review`, detail: `${fmtKes(drafts.total)} in total. Nothing has gone to clients yet: check them, then approve and send.`, href: '/finance/invoices?f_status=draft', tone: 'warn' });
  if (unbilled.n) items.push({ title: `No invoice yet for ${monthLabel(unbilled.period)}`, detail: `${unbilled.n} client${unbilled.n === 1 ? '' : 's'} on a monthly plan ${unbilled.n === 1 ? 'has' : 'have'} neither an invoice nor a draft for it. Drafts are prepared automatically on the 1st; you can also run it from Clients.`, href: '/clients', tone: 'info' });
  if (overdue) items.push({ title: `${overdue} overdue invoice${overdue === 1 ? '' : 's'}`, detail: 'Send reminders or follow up with the client.', href: '/finance/invoices', tone: 'warn' });
  if (waiting) items.push({ title: `${waiting} bill${waiting === 1 ? '' : 's'} waiting for approval`, href: '/finance/bills', tone: 'info' });
  return (
    <>
      <PageHeader title="Finance" description="Every invoice, payment and bill posts to a double-entry ledger, so these figures always agree with the books." actions={<Link className="text-sm text-primary underline dark:text-ink" href="/finance/ledger">Open the ledger</Link>} />
      <Ledger items={[{ label: 'Cash and M-Pesa', value: fmtKes(s.cash) }, { label: 'Owed to you', value: fmtKes(s.receivable), tone: 'primary' }, { label: 'Bills to pay', value: fmtKes(s.billsDue), note: `${s.billsOpen} open` }, { label: s.profit >= 0 ? 'Profit to date' : 'Loss to date', value: fmtKes(Math.abs(s.profit)), tone: s.profit >= 0 ? 'ok' : 'danger' }]} />
      <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Panel><h2 className="mb-3 text-xl">Income by month</h2>{months.some((m) => m.income > 0) ? <TrendArea data={months.filter((m) => m.income > 0 || m.expense > 0).map((m) => ({ label: new Date(m.m + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' }), value: m.income }))} name="Income" unit="KES" /> : <p className="py-10 text-center text-sm text-muted">No income posted yet.</p>}</Panel>
        <Panel><h2 className="mb-3 text-xl">Needs attention</h2><AttentionList items={items} empty="Invoices and bills are up to date." /></Panel>
      </div>
      <Section title="Who owes you" description="Unpaid invoices grouped by how late they are.">
        <Panel padded={false}><table className="w-full text-sm"><thead><tr className="border-b border-line-strong bg-sunken/60 text-left text-muted"><th className="px-4 py-2 font-semibold">Age</th><th className="px-4 py-2 text-right font-semibold">Invoices</th><th className="px-4 py-2 text-right font-semibold">Amount</th></tr></thead>
          <tbody>{s.ageing.map((a) => <tr key={a.bucket} className="border-b border-line last:border-0"><td className="px-4 py-2">{a.label}</td><td className="num px-4 py-2 text-right">{a.count}</td><td className="num px-4 py-2 text-right">{fmtKes(a.amount)}</td></tr>)}</tbody></table></Panel>
      </Section>
      <Section title="Statements" description={s.balanced ? 'Assets equal liabilities plus equity.' : 'The books do not balance. Contact support.'}>
        <div className="grid gap-4 lg:grid-cols-3">
          <Statement title="Income statement" rows={[...s.income, ...s.expense.map((e) => ({ ...e, name: e.name, balance: -e.balance }))]} total={s.profit} totalLabel={s.profit >= 0 ? 'Profit' : 'Loss'} />
          <Statement title="What you own" rows={s.assets} total={s.totalAssets} totalLabel="Total assets" />
          <Statement title="What you owe, and equity" rows={[...s.liabilities, ...s.equity, ...(s.profit ? [{ code: 'P', name: 'Profit to date', balance: s.profit }] : [])]} total={s.totalLiab + s.totalEq} totalLabel="Total" />
        </div>
      </Section>
    </>
  );
}
