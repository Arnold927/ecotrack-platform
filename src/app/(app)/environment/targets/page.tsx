import { Target } from 'lucide-react';
import { requireCan } from '@/server/auth/session';
import { can } from '@/server/rbac';
import { requireActing } from '@/server/env/acting';
import { listSites, targetsWithProgress } from '@/server/env/data';
import { listEvidence } from '@/server/env/evidence';
import { ACCEPT } from '@/server/env/evidence';
import { TARGET_METRICS } from '@/domain/environment';
import { PageHeader, Section, Panel, EmptyState } from '@/components/page';
import { ActionButton, FormDialog } from '@/components/quick-form';
import { StatusBadge } from '@/components/ui/badge';
import { archiveTargetAction, attachEvidenceAction, createTargetAction } from '@/app/actions/environment';
import { addDaysStr } from '@/domain/environment';
import { fmtDate, fmtDec } from '@/lib/utils';

export const metadata = { title: 'Targets' };
const today = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);

const WHY: Record<string, string> = {
  achieved: 'The goal has been met.',
  on_track: 'At or ahead of the straight path to the goal.',
  behind: 'Behind the straight path to the goal.',
  no_data: 'Not enough recent entries to judge yet.',
};

export default async function TargetsPage() {
  const u = await requireCan('env:read');
  const a = await requireActing(u);
  const write = can(u.role, 'env:write');
  const [targets, sites, files] = await Promise.all([targetsWithProgress(u, a.orgId), listSites(u, a.orgId), listEvidence(u, a.orgId, { entity: 'target' })]);
  const t0 = today();
  const metricOpts = Object.entries(TARGET_METRICS).map(([value, m]) => ({ value, label: `${m.label} (${m.unit})` }));
  const fields = [
    { name: 'title', label: 'Name', placeholder: 'Cut grid electricity by 10%', span: 2 as const },
    { name: 'metric', label: 'What it is about', type: 'select' as const, required: true, options: metricOpts, span: 2 as const },
    { name: 'siteId', label: 'Site', type: 'select' as const, options: sites.map((s) => ({ value: s.id, label: s.name })), hint: 'Leave empty for all sites together.' },
    { name: 'changePct', label: 'Change wanted (%)', type: 'number' as const, hint: 'A cut for things you want less of, a rise for things you want more of. For a percentage measure this is points.' },
    { name: 'baselineFrom', label: 'Baseline starts', type: 'date' as const, value: addDaysStr(t0, -365), hint: 'The finished period you compare against, at least 30 days.' },
    { name: 'baselineTo', label: 'Baseline ends', type: 'date' as const, value: addDaysStr(t0, -1) },
    { name: 'dueOn', label: 'Achieve by', type: 'date' as const, value: addDaysStr(t0, 365) },
    { name: 'owner', label: 'Who is responsible' },
  ];
  return (
    <>
      <PageHeader title="Targets" description={`${a.name}. A target fixes a baseline from past records, then compares the last 90 days with a straight path to the goal.`}
        actions={write && sites.length > 0 && <FormDialog trigger="Set a target" buttonVariant="primary" title="Set a target" description="The baseline is worked out from your records for the period you choose and then does not change." action={createTargetAction} submit="Set target" fields={fields} />} />
      {!targets.length ? <EmptyState icon={Target} title="No targets yet" description="For example: use 10% less electricity than last year, by 31 December. You need records for the baseline period first." /> : (
        <ul className="grid gap-4 lg:grid-cols-2">{targets.map((g) => {
          const mine = files.filter((f) => f.entityId === g.id);
          return (
            <li key={g.id}><Panel className="h-full">
              <div className="flex items-start justify-between gap-3"><div><h2 className="text-lg">{g.title}</h2><p className="text-sm text-muted">{g.label}{g.site ? ` · ${g.site}` : ' · all sites'}{g.owner ? ` · ${g.owner}` : ''}</p></div><StatusBadge status={g.progress.status} /></div>
              <dl className="mt-4 grid grid-cols-3 gap-3 text-sm">
                <div><dt className="text-muted">Baseline</dt><dd className="num text-base">{fmtDec(g.baseline, 1)}</dd></div>
                <div><dt className="text-muted">Now</dt><dd className="num text-base">{g.progress.current == null ? '–' : fmtDec(g.progress.current, 1)}</dd></div>
                <div><dt className="text-muted">Goal</dt><dd className="num text-base">{fmtDec(g.goal, 1)}</dd></div>
              </dl>
              <p className="mt-1 text-xs text-muted">All in {g.unit}. Baseline from {fmtDate(g.baselineFrom)} to {fmtDate(g.baselineTo)}.</p>
              {g.progress.current != null && <div className="mt-3"><div className="h-2 overflow-hidden rounded-full bg-sunken" role="img" aria-label={`${Math.max(0, Math.min(100, Math.round(g.progress.done ?? 0)))}% of the planned change achieved`}><div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(0, Math.min(100, g.progress.done ?? 0))}%` }} /></div><p className="mt-1 text-xs text-muted">{Math.round(g.progress.done ?? 0)}% of the change achieved. By today the path says {fmtDec(g.progress.expectedNow, 1)}.</p></div>}
              <p className="mt-2 text-sm">{WHY[g.progress.status]} Due {fmtDate(g.dueOn)}{g.overdue ? ', and that date has passed.' : '.'}</p>
              {mine.length > 0 && <ul className="mt-2 text-sm">{mine.map((f) => <li key={f.id}><a className="underline" href={`/api/evidence/${f.id}`}>{f.filename}</a>{f.note ? <span className="text-muted"> · {f.note}</span> : null}</li>)}</ul>}
              {write && <div className="mt-3 flex flex-wrap gap-2">
                <FormDialog trigger="Attach proof" size="sm" icon={false} title="Attach a file to this target" description="PDF, image, CSV, spreadsheet or document, up to 5 MB." action={attachEvidenceAction} hidden={{ entity: 'target', entityId: g.id }} submit="Attach" fields={[{ name: 'file', label: 'File', type: 'file', accept: ACCEPT }, { name: 'note', label: 'Note' }]} />
                <ActionButton action={archiveTargetAction} values={{ id: g.id }} variant="ghost" pending="Archiving">Archive</ActionButton>
              </div>}
            </Panel></li>
          );
        })}</ul>
      )}
      {!sites.length && <Section><Panel className="text-sm text-muted">Add a site and some readings first, on <a className="underline" href="/environment/data">Meters and readings</a>.</Panel></Section>}
    </>
  );
}
