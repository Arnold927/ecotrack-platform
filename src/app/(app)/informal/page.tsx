import { Users2 } from 'lucide-react';
import { requireCan } from '@/server/auth/session';
import { informalOverview } from '@/server/epr/informal';
import { PageHeader, Ledger, Section, Panel, EmptyState } from '@/components/page';
import { DataTable } from '@/components/data-table';
import { StatusBadge } from '@/components/ui/badge';
import { FormDialog, ActionButton } from '@/components/quick-form';
import { PayoutList } from './payouts';
import { fulfilRewardAction, recordSubmissionAction, redeemRewardAction, registerCollectorAction, verifySubmissionAction } from '@/app/actions/epr';
import { INFORMAL_RATES } from '@/domain/epr';
import { fmtInt, fmtKes, kgText } from '@/lib/utils';

export const metadata = { title: 'Informal sector' };

export default async function InformalPage() {
  const u = await requireCan('informal:manage');
  const d = await informalOverview(u);
  const mineFacility = (id: string | null) => !!id && (u.role === 'platform_admin' || u.role === 'nema_officer' || d.submissions.some((s) => s.s.facilityId === id && s.facilityOrg === u.orgId));
  const toPay = d.submissions.filter((s) => s.s.status === 'verified');
  const verifiedKg = d.submissions.filter((s) => ['verified', 'paid'].includes(s.s.status)).reduce((a, s) => a + s.s.weightKg, 0);
  const cols = d.collectors;
  const canRecord = u.orgType !== 'regulator' && u.role !== 'nema_officer';
  const facOpts = d.facilities.map((f) => ({ value: f.id, label: f.name }));
  const matOpts = Object.entries(INFORMAL_RATES).map(([m, r]) => ({ value: m, label: `${m} (KES ${r}/kg)` }));
  return (
    <>
      <PageHeader title="Informal sector" description="Waste pickers and community groups are paid for what they deliver, and their weights count in the verified record."
        actions={canRecord && <>
          <FormDialog trigger="Register collector" title="Register a collector" action={registerCollectorAction} submit="Register" fields={[
            { name: 'name', label: 'Name', span: 2 }, { name: 'phone', label: 'Mobile number', placeholder: '0712 345 678', hint: 'Used for M-Pesa payouts.' }, { name: 'type', label: 'Type', type: 'select', required: true, value: 'waste_picker', options: [{ value: 'waste_picker', label: 'Waste picker' }, { value: 'aggregator', label: 'Aggregator' }, { value: 'youth_group', label: 'Youth group' }, { value: 'household', label: 'Household' }] }, { name: 'location', label: 'Where they work', span: 2 },
          ]} />
          {cols.length > 0 && <FormDialog trigger="Record delivery" buttonVariant="action" title="Record a delivery" description="The receiving facility confirms the weight before anyone is paid." action={recordSubmissionAction} submit="Record" fields={[
            { name: 'collectorId', label: 'Collector', type: 'select', required: true, span: 2, options: cols.map((c) => ({ value: c.c.id, label: c.c.name })) }, { name: 'facilityId', label: 'Delivered to', type: 'select', required: true, options: facOpts }, { name: 'material', label: 'Material', type: 'select', required: true, options: matOpts }, { name: 'weightKg', label: 'Weight (kg)', type: 'number' },
          ]} />}</>} />
      <Ledger items={[
        { label: 'Registered collectors', value: fmtInt(cols.length) }, { label: 'Verified weight', value: kgText(verifiedKg) },
        { label: 'Waiting to be checked', value: fmtInt(d.submissions.filter((s) => s.s.status === 'pending').length), tone: 'primary' }, { label: 'Owed to collectors', value: fmtKes(toPay.reduce((a, s) => a + s.s.payoutKes, 0)), tone: toPay.length ? 'warn' : undefined },
      ]} />
      {d.submissions.some((s) => s.s.status === 'pending' && mineFacility(s.s.facilityId)) && (
        <Section title="Confirm these deliveries" description="Weigh the material and confirm. Payout and points are worked out from the confirmed weight.">
          <Panel padded={false}><ul className="divide-y divide-line">{d.submissions.filter((s) => s.s.status === 'pending' && mineFacility(s.s.facilityId)).map((s) => (
            <li key={s.s.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm"><div><p className="font-medium">{s.collector}</p><p className="text-muted">{kgText(s.s.weightKg)} {s.s.material} to {s.facility}</p></div>
              <div className="flex gap-2"><ActionButton action={verifySubmissionAction} values={{ submissionId: s.s.id, decision: 'verify' }} variant="primary">Confirm weight</ActionButton><ActionButton action={verifySubmissionAction} values={{ submissionId: s.s.id, decision: 'reject' }}>Reject</ActionButton></div></li>))}</ul></Panel>
        </Section>)}
      {toPay.length > 0 && <Section title="Ready to pay" description="Send the money by M-Pesa, then mark these as paid with the reference."><PayoutList items={toPay.map((s) => ({ id: s.s.id, who: s.collector, detail: `${kgText(s.s.weightKg)} ${s.s.material}`, kes: s.s.payoutKes }))} /></Section>}
      <Section title="Collectors">
        {cols.length ? <DataTable dateKey="at" dateLabel="Recorded" searchPlaceholder="Search collectors" filters={[{ key: 'type', label: 'Type' }]} columns={[{ key: 'name', header: 'Name', sub: 'phone' }, { key: 'type', header: 'Type', format: 'status', hideBelow: 'md' }, { key: 'org', header: 'Group', hideBelow: 'lg' }, { key: 'location', header: 'Area', hideBelow: 'lg' }, { key: 'points', header: 'Points', format: 'int', align: 'right' }, { key: 'status', header: 'Status', format: 'status' }]}
          rows={cols.map((c) => ({ id: c.c.id, name: c.c.name, phone: c.c.phone, type: c.c.type, org: c.org, location: c.c.location, points: c.c.points, status: c.c.status }))} />
          : <EmptyState icon={Users2} title="No collectors yet" description="Register the pickers and groups you work with so deliveries and payouts are recorded against them." />}
      </Section>
      <Section title="Deliveries">
        <DataTable dateKey="at" dateLabel="Recorded" searchPlaceholder="Search deliveries" filters={[{ key: 'status', label: 'Status' }, { key: 'material', label: 'Material' }]} defaultSort={{ key: 'at', dir: 'desc' }} empty="No deliveries yet."
          columns={[{ key: 'collector', header: 'Collector', sub: 'facility' }, { key: 'material', header: 'Material', hideBelow: 'md' }, { key: 'kg', header: 'Weight', format: 'kg', align: 'right' }, { key: 'kes', header: 'Payout', format: 'kes', align: 'right', hideBelow: 'md' }, { key: 'points', header: 'Points', format: 'int', align: 'right', hideBelow: 'lg' }, { key: 'at', header: 'Recorded', format: 'date', hideBelow: 'lg' }, { key: 'status', header: 'Status', format: 'status' }]}
          rows={d.submissions.map((s) => ({ id: s.s.id, collector: s.collector, facility: s.facility, material: s.s.material, kg: s.s.weightKg, kes: s.s.payoutKes, points: s.s.pointsAwarded, at: s.s.createdAt, status: s.s.status }))} />
      </Section>
      <Section title="Rewards" description="Points can be exchanged for goods and airtime. Requests are fulfilled by the group that registered the collector.">
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel padded={false}><ul className="divide-y divide-line">{d.rewards.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-sm"><span><span className="font-medium">{r.name}</span> <span className="text-muted">· {r.pointsCost} points</span></span>
              {cols.length > 0 && canRecord && <FormDialog trigger="Redeem" icon={false} size="sm" title={`Redeem ${r.name}`} action={redeemRewardAction} hidden={{ rewardId: r.id }} submit="Request reward" fields={[{ name: 'collectorId', label: 'Collector', type: 'select', required: true, span: 2, options: cols.map((c) => ({ value: c.c.id, label: `${c.c.name} (${c.c.points} points)` })) }]} />}</li>))}</ul></Panel>
          <Panel padded={false}>{d.redemptions.length ? <ul className="divide-y divide-line">{d.redemptions.map((r) => (
            <li key={r.r.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-sm"><span>{r.collector}: {r.reward}</span><span className="flex items-center gap-2"><StatusBadge status={r.r.status === 'requested' ? 'pending' : r.r.status} />
              {r.r.status === 'requested' && <FormDialog trigger="Fulfil" icon={false} size="sm" title={`Fulfil ${r.reward}`} action={fulfilRewardAction} hidden={{ redemptionId: r.r.id }} submit="Mark fulfilled" fields={[{ name: 'reference', label: 'M-Pesa or voucher reference', span: 2 }]} />}</span></li>))}</ul> : <p className="p-4 text-sm text-muted">No reward requests yet.</p>}</Panel>
        </div>
      </Section>
    </>
  );
}
