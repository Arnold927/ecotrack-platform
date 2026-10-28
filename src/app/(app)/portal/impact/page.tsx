import { requireCan } from '@/server/auth/session';
import { portalImpact } from '@/server/portal';
import { PageHeader, Ledger, Section, Panel, EmptyState } from '@/components/page';
import { WeeklyStreams } from '@/components/charts';
import { fmtDec, fmtKg } from '@/lib/utils';
import { Leaf } from 'lucide-react';

export const metadata = { title: 'Your impact' };

export default async function PortalImpact() {
  const u = await requireCan('portal:client');
  const d = await portalImpact(u);
  if (!d) return <EmptyState icon={Leaf} title="Not linked to a client yet" />;
  const total = fmtKg(d.totalKg), rec = fmtKg(d.recoveredKg), ver = fmtKg(d.verifiedKg);
  return (
    <>
      <PageHeader title="Your impact" description="The last 12 months. Only waste that was weighed in at a recycler and signed off counts as verified." />
      <Ledger items={[{ label: 'Collected', value: total.value, unit: total.unit, note: `${d.pickups} pickups` }, { label: 'Sent for recovery', value: rec.value, unit: rec.unit, tone: 'ok', note: d.totalKg ? `${fmtDec((d.recoveredKg / d.totalKg) * 100, 0)}% of your waste` : undefined }, { label: 'Verified recovered', value: ver.value, unit: ver.unit, tone: 'ok', note: 'Weighed and signed off' }, { label: 'Reward points', value: String(d.points) }]} />
      <Section title="By month"><Panel>{d.months.length ? <WeeklyStreams data={d.months as never} height={260} /> : <p className="py-8 text-center text-sm text-muted">Your first pickup will show here.</p>}</Panel></Section>
      <Section title="Why sorting matters"><Panel><p className="max-w-2xl text-sm">Waste that is separated at the source can be recycled or composted. Waste that arrives mixed usually cannot, and goes to disposal. The more of your waste is sorted into recyclables and organics, the higher your recovery share and the less goes to the landfill.</p></Panel></Section>
    </>
  );
}
