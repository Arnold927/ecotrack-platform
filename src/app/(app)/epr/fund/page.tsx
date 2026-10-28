import { requireCan } from '@/server/auth/session';
import { fundSummary } from '@/server/epr/fund';
import { PageHeader, Ledger, Section, Panel } from '@/components/page';
import { AllocationEditor } from './editor';
import { fmtKes } from '@/lib/utils';

export const metadata = { title: 'Fund allocation' };

export default async function FundPage() {
  await requireCan('epr:regulate');
  const f = await fundSummary();
  return (
    <>
      <PageHeader title="Fund allocation" description="EPR fees that have been paid go into one fund. Set how it is shared between recovery, collection and community work." />
      <Ledger items={[{ label: 'Fees invoiced', value: fmtKes(f.invoiced) }, { label: 'Fees collected', value: fmtKes(f.collected), tone: 'ok' }, { label: 'Still to collect', value: fmtKes(f.invoiced - f.collected) }]} />
      <Section title="How the fund is shared">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <Panel><AllocationEditor initial={f.allocations.map((a) => ({ category: a.category, sharePct: a.sharePct, note: a.note ?? '' }))} /></Panel>
          <Panel className="self-start"><h3 className="mb-3 text-base">At today’s collected total</h3>
            <ul className="grid gap-2 text-sm">{f.allocations.map((a) => <li key={a.id} className="flex justify-between gap-3"><span>{a.category} <span className="text-muted">{a.sharePct}%</span></span><span className="num font-medium">{fmtKes(a.amountKes)}</span></li>)}</ul></Panel>
        </div>
      </Section>
    </>
  );
}
