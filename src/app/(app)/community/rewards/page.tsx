import { requireCan } from '@/server/auth/session';
import { communityRewards } from '@/server/community';
import { PageHeader, Ledger, Section, Panel } from '@/components/page';
import { ActionButton } from '@/components/quick-form';
import { redeemAction } from '@/app/actions/work';
import { fmtDate, fmtKes } from '@/lib/utils';

export const metadata = { title: 'Rewards' };

export default async function RewardsPage() {
  const u = await requireCan('citizen:report');
  const d = await communityRewards(u);
  return (
    <>
      <PageHeader title="Rewards" description="You earn points when a problem you reported is fixed. Spend them here. The county team contacts you to hand over the reward." />
      <Ledger items={[{ label: 'Your points', value: String(d.points), tone: 'primary' }]} />
      <Section title="Choose a reward"><div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">{d.catalog.map((r) => (
        <Panel key={r.id}><h3 className="text-base">{r.name}</h3><p className="text-sm text-muted">Worth about {fmtKes(r.kesValue)}</p><p className="my-3 text-2xl font-bold">{r.pointsCost}<span className="text-sm font-normal text-muted"> points</span></p>
          {d.points >= r.pointsCost ? <ActionButton action={redeemAction} values={{ rewardId: r.id }} variant="primary" size="md">Redeem</ActionButton> : <p className="text-sm text-muted">{r.pointsCost - d.points} more points to go</p>}</Panel>))}</div></Section>
      <Section title="Points history"><Panel padded={false}>{d.ledger.length ? <ul className="divide-y divide-line text-sm">{d.ledger.map((l) => <li key={l.id} className="flex items-center justify-between gap-2 px-4 py-2.5"><span>{l.reason}{l.delta < 0 && l.refId ? <span className="text-muted"> · code {l.refId}</span> : null}<span className="text-muted"> · {fmtDate(l.createdAt)}</span></span><span className={l.delta < 0 ? 'num' : 'num font-semibold text-ok'}>{l.delta > 0 ? '+' : ''}{l.delta}</span></li>)}</ul> : <p className="px-4 py-6 text-sm text-muted">No points yet. Report a problem to get started.</p>}</Panel></Section>
    </>
  );
}
