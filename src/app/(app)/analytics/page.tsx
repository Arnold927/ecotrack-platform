import { requireCan } from '@/server/auth/session';
import { can } from '@/server/rbac';
import { volumeOutlook, recoveryTrend, topSources, routeEfficiency } from '@/server/queries/analytics';
import { PageHeader, Ledger, Section, Panel, EmptyState } from '@/components/page';
import { DataTable } from '@/components/data-table';
import { OutlookChart, TrendArea } from '@/components/charts';
import { fmtDec, fmtKg } from '@/lib/utils';
import { LineChart } from 'lucide-react';
import { AiPanel } from '@/components/ai-panel';
import { adviseOutlookAction } from '@/app/actions/ai';
import { claudeStatus } from '@/server/ai/claude';

export const metadata = { title: 'Analytics' };

export default async function AnalyticsPage() {
  const u = await requireCan('analytics:read');
  const [vol, rec, top, eff] = await Promise.all([volumeOutlook(u), recoveryTrend(u), can(u.role, 'collections:read') ? topSources(u) : Promise.resolve([]), routeEfficiency(u)]);
  const ai = can(u.role, 'ai:use') ? await claudeStatus(u.orgId) : null;
  const f = vol.fit;
  const nextTotal = vol.outlook.reduce((a, o) => a + o.value, 0);
  const trendWord = f.weeksUsed < 3 ? 'Not enough weeks yet' : f.slope > 0 ? `Up about ${fmtKg(Math.abs(f.slope)).value} ${fmtKg(Math.abs(f.slope)).unit} a week` : `Down about ${fmtKg(Math.abs(f.slope)).value} ${fmtKg(Math.abs(f.slope)).unit} a week`;
  const lastRec = rec[rec.length - 1];
  return (
    <>
      <PageHeader title="Analytics" description="Trends from the records already in the system, and a short look ahead." />
      <Ledger items={[
        { label: 'Weekly trend', value: trendWord.startsWith('Not') ? '–' : f.slope > 0 ? 'Rising' : 'Falling', note: trendWord },
        { label: 'Expected next 4 weeks', value: fmtKg(nextTotal).value, unit: fmtKg(nextTotal).unit, note: f.confidence === 'low' ? 'Low confidence' : f.confidence === 'fair' ? 'Fair confidence' : 'Good confidence' },
        { label: 'Recovery rate, latest month', value: lastRec ? fmtDec(lastRec.value, 0) : '–', unit: lastRec ? '%' : undefined, note: lastRec?.label },
        ...(eff ? [{ label: 'Distance per stop', value: fmtDec(eff.kmPerStop, 1), unit: 'km', note: `${eff.routes} completed routes` }] : []),
      ]} />
      <Section title="Weight collected, with a four-week outlook" description="Weeks are Monday to Sunday, East Africa Time. The week in progress is left out. The shaded band is the range that actual weeks have usually fallen in. It is a straight-line trend, not a promise.">
        <Panel>{vol.history.length >= 3 ? <OutlookChart history={vol.history} outlook={vol.outlook} /> : <EmptyState icon={LineChart} title="Not enough history yet" description="The outlook appears once three full weeks of pickups are recorded." />}</Panel>
        {f.confidence === 'low' && vol.history.length >= 3 && <p className="mt-2 text-sm text-muted">Confidence is low because there are {f.weeksUsed < 6 ? 'fewer than six weeks of data' : 'large week-to-week swings'}. Treat the outlook as a rough guide.</p>}
      </Section>
      {ai && vol.history.length >= 3 && <Section title="Ask the AI engine about the next four weeks" description="A second opinion beside the straight-line trend. The AI engine also weighs the rainy seasons, school terms and holidays."><Panel><AiPanel action={adviseOutlookAction} submit="Ask the AI engine for an outlook" connected={ai.connected} canConnect={can(u.role, 'integrations:manage')} /></Panel></Section>}
      <Section title="Recovery rate by month" description="Share of verified material that was recovered instead of sent to disposal.">
        <Panel>{rec.length ? <TrendArea data={rec.map((r) => ({ label: r.label, value: r.value }))} name="Recovery rate" unit="%" /> : <p className="text-sm text-muted">No verified batches yet.</p>}</Panel>
      </Section>
      {top.length > 0 && <Section title="Biggest sources, last 90 days" description="Where the weight comes from, and how much of it is general waste that could have been sorted."><DataTable columns={[{ key: 'name', header: 'Source' }, { key: 'kg', header: 'Collected', format: 'kg', align: 'right' }, { key: 'pickups', header: 'Pickups', format: 'int', align: 'right', hideBelow: 'sm' }, { key: 'residualShare', header: 'General waste share', format: 'pct', align: 'right' }]} rows={top} /></Section>}
    </>
  );
}
