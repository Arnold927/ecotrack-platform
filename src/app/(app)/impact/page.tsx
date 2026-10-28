import Link from 'next/link';
import { requireUser } from '@/server/auth/session';
import { can } from '@/server/rbac';
import { notFound } from 'next/navigation';
import { impactSummary } from '@/server/queries/impact';
import { PageHeader, Ledger, Section, Panel } from '@/components/page';
import { Button } from '@/components/ui/button';
import { TrendArea } from '@/components/charts';
import { fmtDec, fmtInt, fmtKes, kgText } from '@/lib/utils';

export const metadata = { title: 'Impact' };

export default async function ImpactPage() {
  const u = await requireUser();
  if (!['funder', 'ngo_partner'].includes(u.role) && !can(u.role, 'analytics:read')) notFound();
  const s = await impactSummary(u);
  const diverted = s.receivedKg ? s.outputKg / s.receivedKg : 0;
  const maxMat = Math.max(1, ...s.byMaterial.map((m) => m.output));
  return (
    <>
      <PageHeader title="Impact" description="Outcomes that an independent reviewer has signed off. Nothing here is estimated from unverified collection weights."
        actions={can(u.role, 'reports:generate') && <Button asChild variant="secondary"><Link href="/reports">Generate impact report</Link></Button>} />
      <Ledger items={[
        { label: 'Verified recovered', value: kgText(s.outputKg) }, { label: 'Share of material recovered', value: `${fmtDec(diverted * 100, 0)}%`, note: 'Of what reached a processor' },
        { label: 'Emissions avoided', value: fmtDec(s.co2eKg / 1000, 1), unit: 't CO₂e' }, { label: 'Verified batches', value: fmtInt(s.batches) },
      ]} />
      <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <section><h2 className="mb-3 text-xl">Recovered each month</h2><Panel>{s.trend.length > 1 ? <TrendArea data={s.trend.map((t) => ({ label: t.label, value: Math.round(t.output) }))} name="Recovered" unit="kg" height={240} /> : <p className="py-10 text-center text-sm text-muted">The trend appears once there are two months of verified batches.</p>}</Panel></section>
        <section><h2 className="mb-3 text-xl">By material</h2>
          <Panel><ul className="grid gap-3 text-sm">{s.byMaterial.map((m) => (<li key={m.material}><div className="flex justify-between"><span>{m.material}</span><span className="num font-medium">{kgText(m.output)}</span></div><div className="mt-1 h-2 rounded-sm bg-sunken"><div className="h-full rounded-sm bg-primary" style={{ width: `${(m.output / maxMat) * 100}%` }} /></div></li>))}{!s.byMaterial.length && <li className="text-muted">No verified batches yet.</li>}</ul></Panel></section>
      </div>
      <Section title="People and markets">
        <div className="grid gap-4 md:grid-cols-3">
          <Panel><p className="text-sm text-muted">Informal collectors working with the platform</p><p className="num display text-3xl font-bold">{fmtInt(s.informal.collectors)}</p></Panel>
          <Panel><p className="text-sm text-muted">Paid to collectors for verified deliveries</p><p className="num display text-3xl font-bold">{fmtKes(s.informal.payoutKes)}</p><p className="text-sm text-muted">{kgText(s.informal.kg)} delivered</p></Panel>
          <Panel><p className="text-sm text-muted">Recovery credits issued</p><p className="num display text-3xl font-bold">{fmtDec(s.credits.tonnes, 1)}<span className="text-base text-muted"> t</span></p><p className="text-sm text-muted">{fmtDec(s.credits.redeemedTonnes, 1)} t already used by producers</p></Panel>
        </div>
      </Section>
    </>
  );
}
