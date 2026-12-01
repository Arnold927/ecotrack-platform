import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireUser } from '@/server/auth/session';
import { can } from '@/server/rbac';
import { PageHeader, Ledger, Section, Panel } from '@/components/page';
import { WeeklyStreams } from '@/components/charts';
import { StreamBar } from '@/components/streams';
import { AttentionList, type Attention } from '@/components/attention';
import { DataTable } from '@/components/data-table';
import { Button } from '@/components/ui/button';
import { firstName, fmtDate, fmtDec, fmtInt, fmtKg } from '@/lib/utils';
import * as q from '@/server/queries/overview';
import { homeFor } from '@/lib/nav';
import { scorecard } from '@/server/ratings';

export const metadata = { title: 'Overview' };

export default async function Overview() {
  const u = await requireUser();
  if (u.role === 'client_user' || u.role === 'community_user' || u.role === 'env_manager' || u.role === 'consultant' || u.role === 'verifier') redirect(homeFor(u.role));
  const first = firstName(u.name);

  if (u.role === 'waste_collector') {
    const today = await q.collectorToday(u);
    const kg = fmtKg(today.kg);
    return (
      <>
        <PageHeader title={`Good day, ${first}`} description="Your pickups for today." actions={<Button asChild variant="action" size="lg"><Link href="/collect">Record a pickup</Link></Button>} />
        <Ledger items={[{ label: 'Pickups today', value: fmtInt(today.n) }, { label: 'Weight today', value: kg.value, unit: kg.unit }]} />
      </>
    );
  }

  const [weekly, totals, mc, rec, awaiting] = await Promise.all([q.weeklyByStream(u), q.chainTotals(u), q.manifestCounts(u), q.verifiedRecovery(u), q.awaitingVerification(u)]);
  const kg = fmtKg(totals.kg), out = fmtKg(rec.outputKg);
  const attention: Attention[] = [];
  let ledger = [] as Parameters<typeof Ledger>[0]['items'];
  let desc = u.orgName ?? '';
  let extra: React.ReactNode = null;

  const operator = u.orgType === 'operator';
  const recycler = u.orgType === 'recycler';

  if (operator && u.orgId) {
    const [un, veh] = await Promise.all([q.unmanifestedCount(u.orgId), q.expiringVehicles(u.orgId)]);
    if (un.n) attention.push({ title: `${un.n} ${un.n === 1 ? 'pickup is' : 'pickups are'} not on a manifest`, detail: `${fmtKg(un.kg).value} ${fmtKg(un.kg).unit} waiting to be dispatched`, href: '/manifests/new' });
    if (mc.disputed) attention.push({ title: `${mc.disputed} disputed ${mc.disputed === 1 ? 'manifest' : 'manifests'}`, href: '/manifests', tone: 'danger' });
    const today = new Date().toISOString().slice(0, 10);
    for (const v of veh) {
      const items = [['NEMA permit', v.nema], ['Inspection', v.insp], ['Insurance', v.ins]] as const;
      for (const [what, d] of items) if (d && d <= new Date(Date.now() + 60 * 864e5).toISOString().slice(0, 10)) attention.push({ title: `${v.reg}: ${what} ${d < today ? 'expired' : 'expires'} ${fmtDate(d)}`, href: '/fleet', tone: d < today ? 'danger' : 'warn' });
    }
    desc = `${u.orgName}. The last 30 days.`;
    ledger = [
      { label: 'Collected', value: kg.value, unit: kg.unit, note: `${fmtInt(totals.pickups)} pickups` },
      { label: 'Sent for recovery', value: fmtDec(totals.recoveryShare * 100, 0), unit: '%' },
      { label: 'On the road', value: fmtInt(mc.in_transit ?? 0) },
      { label: 'Verified recovery', value: out.value, unit: out.unit, tone: 'ok', note: `${fmtDec(rec.co2eKg / 1000, 1)} t CO₂e avoided` },
      { label: 'Not yet manifested', value: fmtInt(un.n), tone: un.n ? 'warn' : undefined },
    ];
  } else if (recycler && u.orgId) {
    const credits = await q.creditSummary(u.orgId);
    const inc = mc.in_transit ?? 0;
    if (inc) attention.push({ title: `${inc} ${inc === 1 ? 'load is' : 'loads are'} on the way`, href: '/receiving', tone: 'info' });
    if (mc.delivered) attention.push({ title: `${mc.delivered} delivered ${mc.delivered === 1 ? 'load is' : 'loads are'} waiting to be processed or verified`, href: '/processing' });
    if (awaiting) attention.push({ title: `${awaiting} ${awaiting === 1 ? 'batch is' : 'batches are'} waiting for independent verification`, href: '/processing', tone: 'info' });
    ledger = [
      { label: 'Loads on the way', value: fmtInt(inc) }, { label: 'Verified recovery', value: out.value, unit: out.unit, tone: 'ok' },
      { label: 'Diverted from disposal', value: fmtDec(rec.diversion * 100, 0), unit: '%' }, { label: 'Credits available', value: fmtDec(credits.tonnes, 1), unit: 't', note: `${credits.n} credits` },
      { label: 'Awaiting verification', value: fmtInt(awaiting), tone: awaiting ? 'warn' : undefined },
    ];
    desc = `${u.orgName}. Everything that has come through your facilities.`;
  } else {
    // regulators, municipalities, funders, producers, NGOs: the whole chain
    if (awaiting && can(u.role, 'processing:verify')) attention.push({ title: `${awaiting} ${awaiting === 1 ? 'batch needs' : 'batches need'} your verification`, href: '/processing' });
    if (mc.disputed) attention.push({ title: `${mc.disputed} disputed ${mc.disputed === 1 ? 'manifest' : 'manifests'}`, href: '/manifests', tone: 'danger' });
    const [league, landfill] = await Promise.all([can(u.role, 'collections:read') ? q.operatorLeague() : Promise.resolve([]), can(u.role, 'landfill:read') ? q.landfillHeadroom() : Promise.resolve(null)]);
    ledger = [
      { label: 'Collected, last 30 days', value: kg.value, unit: kg.unit, note: `${fmtInt(totals.pickups)} pickups` },
      { label: 'Sent for recovery', value: fmtDec(totals.recoveryShare * 100, 0), unit: '%' },
      { label: 'Verified recovery', value: out.value, unit: out.unit, tone: 'ok', note: `${fmtInt(rec.batches)} batches` },
      { label: 'Emissions avoided', value: fmtDec(rec.co2eKg / 1000, 1), unit: 't CO₂e' },
      landfill ? { label: 'Landfill headroom', value: fmtDec(((landfill.total - landfill.used) / (landfill.total || 1)) * 100, 0), unit: '%', note: landfill.name, tone: (landfill.total - landfill.used) / (landfill.total || 1) < 0.1 ? 'warn' : undefined } : { label: 'Open manifests', value: fmtInt((mc.in_transit ?? 0) + (mc.delivered ?? 0)) },
    ];
    desc = 'Verified waste records across all operators in the system.';
    if (league.length) extra = (
      <Section title="Operators, last 30 days" description="Ranked by weight collected.">
        <DataTable pageSize={8} columns={[{ key: 'name', header: 'Operator' }, { key: 'kg', header: 'Collected', format: 'kg', align: 'right' }, { key: 'share', header: 'Sent for recovery', format: 'pct', align: 'right' }]}
          rows={league.map((l) => ({ id: l.id, name: l.name, kg: Number(l.kg), share: Number(l.kg) ? Number(l.recovered) / Number(l.kg) : 0 }))} />
      </Section>
    );
  }

  if ((operator || recycler) && u.orgId && can(u.role, 'ratings:read')) {
    const card = await scorecard(u, u.orgId);
    if (card) extra = (
      <Section title="Eco rating and ESG" description="Worked out from your own records over the last 90 days.">
        <Panel>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <p className="text-sm"><span className="num text-2xl font-bold">{card.eco.rated ? `${card.eco.grade} · ${Math.round(card.eco.score!)}` : 'Not rated yet'}</span> <span className="text-muted">eco rating</span><span className="mx-3 text-line">|</span><span className="num text-2xl font-bold">{card.esg.rated ? Math.round(card.esg.score!) : 'Not rated yet'}</span> <span className="text-muted">ESG score</span></p>
            <Button asChild variant="secondary" size="md"><Link href="/rating">See what drives them</Link></Button>
          </div>
        </Panel>
      </Section>
    );
  }

  return (
    <>
      <PageHeader title={`Good day, ${first}`} description={desc} />
      <Ledger items={ledger} />
      {attention.length > 0 && <Section title="Needs attention"><AttentionList items={attention} /></Section>}
      <Section title="Weight collected each week" description="By waste stream, last 12 weeks."><Panel><WeeklyStreams data={weekly} /></Panel></Section>
      <Section title="Mix, last 30 days"><StreamBar data={totals.byStream} /></Section>
      {extra}
    </>
  );
}
