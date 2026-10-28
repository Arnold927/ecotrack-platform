import { requireCan } from '@/server/auth/session';
import { listProducers } from '@/server/epr/producers';
import { listDeclarations } from '@/server/epr/declarations';
import { db, t } from '@/db';
import { getPolicy } from '@/server/epr/policy';
import { describePolicy } from '@/domain/epr';
import { PageHeader, Ledger, Section, Panel } from '@/components/page';
import { DataTable } from '@/components/data-table';
import { FormDialog, QuickForm } from '@/components/quick-form';
import { recordPaymentAction, reviewDeclarationAction, reviewProducerAction, saveRateAction, savePolicyAction } from '@/app/actions/epr';
import { fmtDate, fmtDec, fmtKes } from '@/lib/utils';

export const metadata = { title: 'EPR oversight' };

export default async function OversightPage() {
  const u = await requireCan('epr:regulate');
  const [producers, decls, rates, policy] = await Promise.all([listProducers(u), listDeclarations(u), db.select().from(t.eprFeeRates).orderBy(t.eprFeeRates.material), getPolicy()]);
  const pending = decls.filter((d) => d.d.status === 'submitted');
  const approved = decls.filter((d) => d.d.status === 'approved');
  const invoiced = approved.reduce((a, d) => a + (d.invoiceTotal ?? 0), 0), paid = approved.reduce((a, d) => a + (d.invoicePaid ?? 0), 0);
  const unpaid = approved.filter((d) => d.invoiceNo && d.invoiceStatus !== 'paid');
  const invIds = unpaid.length ? await db.select({ id: t.invoices.id, number: t.invoices.number, total: t.invoices.total, paid: t.invoices.amountPaid }).from(t.invoices) : [];
  return (
    <>
      <PageHeader title="EPR oversight" description="Approve producers and declarations, set the rates and targets, and track the fees that fund recovery." />
      <Ledger items={[
        { label: 'Registered producers', value: String(producers.filter((p) => p.p.status === 'active').length) },
        { label: 'Waiting for you', value: String(pending.length + producers.filter((p) => p.p.status === 'pending').length), tone: pending.length || producers.some((p) => p.p.status === 'pending') ? 'primary' : undefined },
        { label: 'Fees invoiced', value: fmtKes(invoiced) }, { label: 'Fees collected', value: fmtKes(paid), tone: 'ok' },
      ]} />
      {(pending.length > 0 || producers.some((p) => p.p.status === 'pending')) && (
        <Section title="Needs your decision">
          <div className="grid gap-3">
            {producers.filter((p) => p.p.status === 'pending').map((p) => (
              <Panel key={p.p.id} className="flex flex-wrap items-center justify-between gap-3"><div><p className="font-medium">{p.org} wants to register as a producer</p><p className="text-sm text-muted">{p.p.brands.join(', ')} · {p.p.category}</p></div>
                <div className="flex gap-2"><FormDialog trigger="Approve" icon={false} buttonVariant="primary" size="sm" title={`Approve ${p.org}`} action={reviewProducerAction} hidden={{ producerId: p.p.id, decision: 'active' }} submit="Approve" fields={[]} />
                  <FormDialog trigger="Reject" icon={false} size="sm" title={`Reject ${p.org}`} action={reviewProducerAction} hidden={{ producerId: p.p.id, decision: 'rejected' }} submit="Reject" variant="danger" fields={[{ name: 'note', label: 'Reason', type: 'textarea', rows: 2 }]} /></div></Panel>))}
            {pending.map((d) => (
              <Panel key={d.d.id}>
                <div className="flex flex-wrap items-baseline justify-between gap-2"><p className="font-medium">{d.org} · {d.d.period}</p><p className="num text-lg font-bold">{fmtKes(d.d.feeKes)}</p></div>
                <table className="mt-3 w-full text-sm"><thead className="text-left text-muted"><tr><th className="py-1 font-medium">Material</th><th className="py-1 text-right font-medium">Placed</th><th className="py-1 text-right font-medium">{d.d.lines.policy?.basis === 'placed' ? 'Chargeable' : 'Target'}</th><th className="py-1 text-right font-medium">Covered</th><th className="py-1 text-right font-medium">Fee</th></tr></thead>
                  <tbody>{d.d.lines.lines.map((l) => <tr key={l.material} className="border-t border-line"><td className="py-1.5">{l.material}</td><td className="num py-1.5 text-right">{fmtDec(l.tonnes, 2)} t</td><td className="num py-1.5 text-right">{fmtDec(l.obligationTonnes, 2)} t</td><td className="num py-1.5 text-right">{fmtDec(l.coveredTonnes, 2)} t</td><td className="num py-1.5 text-right">{fmtKes(l.feeKes)}</td></tr>)}</tbody></table>
                {d.d.lines.exempt && <p className="mt-2 text-sm text-muted">Under the exemption limit, so no fee is due.</p>}
                {d.d.lines.minimumApplied && <p className="mt-2 text-sm text-muted">The minimum fee of {fmtKes(d.d.lines.policy?.minimumFeeKes ?? 0)} applies.</p>}
                <p className="mt-2 text-sm text-muted">{d.d.lines.creditIds.length} verified credit{d.d.lines.creditIds.length === 1 ? '' : 's'} redeemed.</p>
                <div className="mt-3 flex gap-2">
                  <FormDialog trigger="Approve and invoice" icon={false} buttonVariant="primary" size="sm" title={`Approve ${d.d.period} for ${d.org}`} description={d.d.feeKes > 0 ? `This invoices ${fmtKes(d.d.feeKes)} to the producer.` : 'No fee is due.'} action={reviewDeclarationAction} hidden={{ declarationId: d.d.id, decision: 'approve' }} submit="Approve" fields={[]} />
                  <FormDialog trigger="Send back" icon={false} size="sm" title="Send back for correction" description="Redeemed credits are returned to the producer." action={reviewDeclarationAction} hidden={{ declarationId: d.d.id, decision: 'reject' }} submit="Send back" variant="danger" fields={[{ name: 'note', label: 'What needs to change', type: 'textarea', rows: 3 }]} />
                </div>
              </Panel>))}
          </div>
        </Section>)}
      <Section title="Producers">
        <DataTable searchPlaceholder="Search producers" columns={[{ key: 'org', header: 'Producer', sub: 'brands' }, { key: 'pin', header: 'KRA PIN', hideBelow: 'md' }, { key: 'since', header: 'Registered', format: 'date', hideBelow: 'md' }, { key: 'status', header: 'Status', format: 'status' }]}
          rows={producers.map((p) => ({ id: p.p.id, org: p.org, brands: p.p.brands.join(', '), pin: p.kraPin, since: p.p.registeredAt, status: p.p.status }))} />
      </Section>
      <Section title="Declarations">
        <DataTable searchPlaceholder="Search producer or period" filters={[{ key: 'status', label: 'Status' }]} defaultSort={{ key: 'at', dir: 'desc' }} columns={[{ key: 'org', header: 'Producer' }, { key: 'period', header: 'Period', format: 'code' }, { key: 'tonnes', header: 'Placed (t)', format: 'dec', align: 'right', hideBelow: 'md' }, { key: 'covered', header: 'Covered (t)', format: 'dec', align: 'right', hideBelow: 'lg' }, { key: 'fee', header: 'Fee', format: 'kes', align: 'right' }, { key: 'invoice', header: 'Invoice', hideBelow: 'lg' }, { key: 'status', header: 'Status', format: 'status' }]}
          rows={decls.map((d) => ({ id: d.d.id, org: d.org, period: d.d.period, tonnes: d.d.lines.placedTonnes, covered: d.d.lines.coveredTonnes, fee: d.d.feeKes, invoice: d.invoiceNo ? `${d.invoiceNo} · ${d.invoiceStatus?.replace('_', ' ')}` : null, status: d.d.status, at: d.d.createdAt }))} />
        {unpaid.length > 0 && (
          <div className="mt-4"><h3 className="mb-2 text-base">Record a payment</h3>
            <QuickForm action={recordPaymentAction} submit="Record payment" pending="Saving" className="sm:grid-cols-4" cols={2} fields={[
              { name: 'invoiceId', label: 'Invoice', type: 'select', required: true, options: invIds.filter((i) => unpaid.some((u2) => u2.invoiceNo === i.number)).map((i) => ({ value: i.id, label: `${i.number} · ${fmtKes(i.total - i.paid)} due` })) },
              { name: 'amount', label: 'Amount received (KES)', type: 'number' }, { name: 'method', label: 'Method', type: 'select', required: true, value: 'mpesa', options: [{ value: 'mpesa', label: 'M-Pesa' }, { value: 'bank', label: 'Bank transfer' }, { value: 'cash', label: 'Cash' }, { value: 'cheque', label: 'Cheque' }] }, { name: 'reference', label: 'Reference', placeholder: 'M-Pesa code' },
            ]} /></div>)}
      </Section>
      <Section title="Fee rules" description="How the fee is worked out. Changes apply to declarations sent from now on. Declarations already sent keep the figures they were calculated with.">
        <Panel className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div>
            <h3 className="mb-2 text-base">In force now</h3>
            <ul className="grid gap-1.5 text-sm">{describePolicy(policy).map((line) => <li key={line} className="flex gap-2"><span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-primary" /><span>{line}</span></li>)}</ul>
          </div>
          <QuickForm action={savePolicyAction} resetOnSuccess={false} submit="Save fee rules" pending="Saving" cols={1} fields={[
            { name: 'basis', label: 'The fee is charged on', type: 'select', required: true, value: policy.basis, options: [{ value: 'shortfall', label: 'The shortfall against the recovery target (pay or prove)' }, { value: 'placed', label: 'Every tonne placed on the market' }] },
            { name: 'creditsOffset', label: 'Verified recovery credits reduce the fee', type: 'checkbox', value: policy.creditsOffset ? 'true' : '' },
            { name: 'exemptBelowTonnes', label: 'No fee below this many tonnes a quarter', type: 'number', value: policy.exemptBelowTonnes, hint: 'Zero means nobody is exempt.' },
            { name: 'minimumFeeKes', label: 'Minimum fee when a fee is due (KES)', type: 'number', value: policy.minimumFeeKes, hint: 'Zero means no minimum. Producers who cover their whole target still pay nothing.' },
          ]} />
        </Panel>
      </Section>
      <Section title="Rates and targets" description={policy.basis === 'placed' ? 'The rate per tonne is what counts. Recovery targets are not used while the fee is charged on every tonne placed. Past declarations keep the figures they were calculated with.' : 'Changes apply to declarations submitted from now on. Past declarations keep the figures they were calculated with.'}
        actions={<FormDialog trigger="Add material" title="Add a material" action={saveRateAction} submit="Save" fields={[{ name: 'material', label: 'Material' }, { name: 'ratePerTonneKes', label: 'Rate per tonne (KES)', type: 'number' }, { name: 'targetRecoveryPct', label: 'Recovery target (%)', type: 'number' }, { name: 'note', label: 'Note' }]} />}>
        <Panel padded={false}><ul className="divide-y divide-line">{rates.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-sm"><div><p className="font-medium">{r.material}</p><p className="text-muted">{r.note} · updated {fmtDate(r.updatedAt)}</p></div>
            <div className="flex items-center gap-4"><span className="num">{fmtKes(r.ratePerTonneKes)} / t</span><span className="num text-muted">{r.targetRecoveryPct}% target</span>
              <FormDialog trigger="Edit" icon={false} size="sm" title={`Edit ${r.material}`} action={saveRateAction} hidden={{ material: r.material }} submit="Save" fields={[{ name: 'ratePerTonneKes', label: 'Rate per tonne (KES)', type: 'number', value: r.ratePerTonneKes }, { name: 'targetRecoveryPct', label: 'Recovery target (%)', type: 'number', value: r.targetRecoveryPct }]} /></div></li>))}</ul></Panel>
      </Section>
    </>
  );
}
