import Link from 'next/link';
import { Recycle, Clock } from 'lucide-react';
import { requireCan } from '@/server/auth/session';
import { listProducers, listProducts, producerFor } from '@/server/epr/producers';
import { listDeclarations, ownedCredits } from '@/server/epr/declarations';
import { db, t } from '@/db';
import { getPolicy } from '@/server/epr/policy';
import { PageHeader, Ledger, Section, Panel, EmptyState } from '@/components/page';
import { DataTable } from '@/components/data-table';
import { Button } from '@/components/ui/button';
import { FormDialog, QuickForm, ActionButton } from '@/components/quick-form';
import { addProductAction, registerProducerAction, removeProductAction } from '@/app/actions/epr';
import { calcDeclaration, describePolicy, quarterOf } from '@/domain/epr';
import { fmtDec, fmtKes } from '@/lib/utils';

export const metadata = { title: 'Producer duties' };

export default async function EprPage({ searchParams }: { searchParams: Promise<{ declared?: string }> }) {
  const u = await requireCan('epr:producer');
  const { declared } = await searchParams;
  const prod = await producerFor(u);
  const [rates, policy] = await Promise.all([db.select().from(t.eprFeeRates).orderBy(t.eprFeeRates.material), getPolicy()]);

  if (u.orgType === 'pro') {
    const members = await listProducers(u);
    return (<><PageHeader title="Producer duties" description="Members of your producer responsibility organisation and where each stands." />
      <DataTable searchPlaceholder="Search members" empty="No producers have joined yet." columns={[{ key: 'org', header: 'Member' }, { key: 'brands', header: 'Brands', hideBelow: 'md' }, { key: 'status', header: 'Registration', format: 'status' }]} rows={members.map((m) => ({ id: m.p.id, org: m.org, brands: m.p.brands.join(', '), status: m.p.status }))} /></>);
  }

  if (!prod) {
    return (<><PageHeader title="Producer duties" description="Producers that place packaging on the Kenyan market must register, declare what they place and meet recovery targets or pay on the shortfall." />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <Panel><h2 className="mb-3 text-xl">Register your organisation</h2>
          <QuickForm action={registerProducerAction} submit="Send for approval" pending="Sending" resetOnSuccess={false} fields={[
            { name: 'brands', label: 'Brands you place on the market', span: 2, placeholder: 'Savanna Cola, Savanna Water', hint: 'Separate brands with commas.' }, { name: 'category', label: 'What you make', span: 2, placeholder: 'Beverages' },
          ]} /></Panel>
        <Panel className="self-start text-sm text-muted">NEMA reviews registrations. Once approved you can list your products, declare each quarter and buy verified recovery credits.</Panel></div></>);
  }

  const [products, decls, credits] = await Promise.all([listProducts(u), listDeclarations(u), ownedCredits(u.orgId!)]);
  const q = quarterOf(new Date());
  const byMat = new Map<string, number>(); for (const p of products) byMat.set(p.material, (byMat.get(p.material) ?? 0) + p.annualVolumeKg / 1000 / 4);
  const rateRows = rates.map((r) => ({ material: r.material, ratePerTonneKes: r.ratePerTonneKes, targetRecoveryPct: r.targetRecoveryPct }));
  const est = byMat.size ? calcDeclaration([...byMat.entries()].map(([material, tonnes]) => ({ material, tonnes })), rateRows, credits.map((c) => ({ tonnes: c.c.tonnes, stream: c.stream })), policy) : null;
  const heldT = credits.reduce((a, c) => a + c.c.tonnes, 0);
  const paidUp = decls.filter((d) => d.d.status === 'approved').length;
  return (
    <>
      <PageHeader title="Producer duties" description={policy.basis === 'placed' ? (policy.creditsOffset ? 'Declare the packaging you place on the market each quarter. The fee is charged on every tonne, less what verified credits cover.' : 'Declare the packaging you place on the market each quarter. The fee is charged on every tonne.') : 'Declare the packaging you place on the market and meet your recovery target with verified credits, or pay the rate on what falls short.'}
        actions={prod.status === 'active' && <Button asChild variant="action"><Link href="/epr/declare">Declare {q}</Link></Button>} />
      {declared && <Panel className="mb-6 border-ok/40 bg-ok-soft text-sm"><b>{declared}</b> was submitted to NEMA. You will be told when it is reviewed.</Panel>}
      {prod.status !== 'active' && <Panel className="mb-6 flex items-center gap-3 text-sm"><Clock className="size-5 text-warn" /><span>Your registration is <b>{prod.status}</b>. You can add products now; declarations open once NEMA approves.</span></Panel>}
      <Ledger items={[
        { label: 'Placed on market per quarter', value: fmtDec(est?.placedTonnes ?? 0, 1), unit: 't', note: 'From your product list' },
        { label: policy.basis === 'placed' ? 'Chargeable tonnes' : 'Recovery target', value: fmtDec(est?.obligationTonnes ?? 0, 1), unit: 't' },
        { label: 'Credits you hold', value: fmtDec(heldT, 1), unit: 't', tone: heldT ? 'ok' : undefined, href: '/epr/credits' },
        { label: 'Estimated fee for a quarter', value: fmtKes(est?.feeKes ?? 0), note: 'After applying your credits' },
      ]} />
      <Section title="Declarations" description={`${paidUp} approved so far.`}>
        <DataTable searchPlaceholder="Search periods" empty="You have not declared yet." defaultSort={{ key: 'at', dir: 'desc' }} columns={[{ key: 'period', header: 'Period', format: 'code' }, { key: 'tonnes', header: 'Placed (t)', format: 'dec', align: 'right' }, { key: 'covered', header: 'Covered by credits (t)', format: 'dec', align: 'right', hideBelow: 'md' }, { key: 'fee', header: 'Fee', format: 'kes', align: 'right' }, { key: 'invoice', header: 'Invoice', hideBelow: 'lg' }, { key: 'status', header: 'Status', format: 'status' }]}
          rows={decls.map((d) => ({ id: d.d.id, period: d.d.period, tonnes: d.d.lines.placedTonnes, covered: d.d.lines.coveredTonnes, fee: d.d.feeKes, invoice: d.invoiceNo ? `${d.invoiceNo} (${d.invoiceStatus?.replace('_', ' ')})` : null, status: d.d.status, at: d.d.createdAt }))} />
        {decls.some((d) => d.d.reviewNote && d.d.status === 'rejected') && <p className="mt-3 text-sm text-danger">NEMA sent a declaration back: {decls.find((d) => d.d.status === 'rejected')?.d.reviewNote}</p>}
      </Section>
      <Section title="Products" description="Packaging you place on the market. Volumes drive your quarterly declaration."
        actions={<FormDialog trigger="Add product" title="Add a product" action={addProductAction} submit="Add product" fields={[
          { name: 'sku', label: 'Product code', placeholder: 'SAV-500' }, { name: 'name', label: 'Product', placeholder: 'Savanna water 500 ml' },
          { name: 'material', label: 'Packaging material', type: 'select', required: true, options: rates.map((r) => ({ value: r.material, label: r.material })) }, { name: 'packagingType', label: 'Packaging type', placeholder: 'Bottle' },
          { name: 'annualVolumeKg', label: 'Packaging placed per year (kg)', type: 'number' }, { name: 'recyclabilityScore', label: 'Recyclability (0 to 100)', type: 'number', value: 70 },
        ]} />}>
        {products.length ? <DataTable searchPlaceholder="Search products" columns={[{ key: 'name', header: 'Product', sub: 'sku' }, { key: 'material', header: 'Material' }, { key: 'kg', header: 'Per year', format: 'kg', align: 'right' }, { key: 'score', header: 'Recyclability (0 to 100)', format: 'int', align: 'right', hideBelow: 'md' }]}
          rows={products.map((p) => ({ id: p.id, name: p.name, sku: p.sku, material: p.material, kg: p.annualVolumeKg, score: p.recyclabilityScore }))} />
          : <EmptyState icon={Recycle} title="No products yet" description="Add the packaged products you sell. Each has a material and a yearly volume." />}
        {products.length > 0 && <details className="mt-3 text-sm"><summary className="cursor-pointer text-muted hover:text-ink">Remove a product</summary><div className="mt-2 flex flex-wrap gap-2">{products.map((p) => <ActionButton key={p.id} action={removeProductAction} values={{ productId: p.id }} variant="ghost">Remove {p.sku}</ActionButton>)}</div></details>}
      </Section>
      <Section title="Rates and targets" description={policy.basis === 'placed' ? 'Set by NEMA. The rate per tonne is charged on everything you place on the market.' : 'Set by NEMA. Targets are the share of each material you must show recovered.'}><DataTable dense searchPlaceholder="Search material" columns={[{ key: 'material', header: 'Material' }, { key: 'rate', header: 'Rate per tonne', format: 'kes', align: 'right' }, { key: 'target', header: 'Recovery target (%)', format: 'int', align: 'right' }]} rows={rates.map((r) => ({ id: r.id, material: r.material, rate: r.ratePerTonneKes, target: r.targetRecoveryPct }))} />
        <ul className="mt-3 grid gap-1 text-sm text-muted">{describePolicy(policy).map((line) => <li key={line}>{line}</li>)}<li>Figures shown are illustrative until NEMA publishes its own.</li></ul></Section>
    </>
  );
}
