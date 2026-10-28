import { requireCan } from '@/server/auth/session';
import { financeSummary } from '@/server/finance/reports';
import { journalList } from '@/server/lists';
import type { SearchParams } from '@/lib/list-params';
import { PageHeader, Section, Panel, ScrollX } from '@/components/page';
import { DataTable } from '@/components/data-table';
import { fmtKes } from '@/lib/utils';

export const metadata = { title: 'Ledger' };

export default async function LedgerPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const u = await requireCan('finance:read');
  const [s, journal] = await Promise.all([financeSummary(u), journalList(u, await searchParams)]);
  const dr = s.tb.reduce((a, x) => a + x.debit, 0), cr = s.tb.reduce((a, x) => a + x.credit, 0);
  return (
    <>
      <PageHeader title="Ledger" description="The double-entry books behind every figure. An entry that does not balance is refused, so debits always equal credits." />
      <Panel padded={false}>
        <ScrollX label="Trial balance by account"><table className="w-full min-w-[22rem] text-sm"><thead><tr className="border-b border-line-strong bg-sunken/60 text-left text-muted"><th className="px-4 py-2 font-semibold">Code</th><th className="px-4 py-2 font-semibold">Account</th><th className="hidden px-4 py-2 font-semibold sm:table-cell">Type</th><th className="px-4 py-2 text-right font-semibold">Debit</th><th className="px-4 py-2 text-right font-semibold">Credit</th></tr></thead>
          <tbody>{s.tb.filter((a) => a.debit || a.credit).map((a) => <tr key={a.id} className="border-b border-line"><td className="num px-4 py-2">{a.code}</td><td className="px-4 py-2">{a.name}</td><td className="hidden px-4 py-2 text-muted sm:table-cell">{a.type}</td><td className="num px-4 py-2 text-right">{a.debit ? fmtKes(a.debit) : ''}</td><td className="num px-4 py-2 text-right">{a.credit ? fmtKes(a.credit) : ''}</td></tr>)}
            <tr className="border-t-2 border-ink/80 font-bold"><td colSpan={2} className="px-4 py-2.5">Trial balance</td><td className="hidden sm:table-cell" /><td className="num px-4 py-2.5 text-right">{fmtKes(dr)}</td><td className="num px-4 py-2.5 text-right">{fmtKes(cr)}</td></tr></tbody></table></ScrollX>
      </Panel>
      <Section title="Journal"><DataTable server={journal.state} rows={journal.rows} searchPlaceholder="Search the journal" filters={[{ key: 'source', label: 'Source' }]} columns={[{ key: 'date', header: 'Date', format: 'date' }, { key: 'memo', header: 'Memo' }, { key: 'source', header: 'Source', hideBelow: 'sm' }, { key: 'debit', header: 'Amount', format: 'kes', align: 'right' }]} empty="No entries yet." /></Section>
    </>
  );
}
