import { requireCan } from '@/server/auth/session';
import { listCases } from '@/server/regulator/enforcement';
import { db, t } from '@/db';
import { inArray } from 'drizzle-orm';
import { PageHeader, Ledger, Section, Panel } from '@/components/page';
import { StatusBadge } from '@/components/ui/badge';
import { FilteredList } from '@/components/filtered-list';
import { FormDialog } from '@/components/quick-form';
import { openCaseAction } from '@/app/actions/regulator';
import { CaseActions } from './case-actions';
import { fmtDate, fmtInt, fmtKes } from '@/lib/utils';
import { CASE_FLOW, SEVERITY_PENALTY } from '@/domain/regulation';

export const metadata = { title: 'Enforcement' };

export default async function EnforcementPage() {
  const u = await requireCan('enforcement:manage');
  const rows = await listCases(u);
  const orgs = await db.select({ id: t.organizations.id, name: t.organizations.name }).from(t.organizations).where(inArray(t.organizations.type, ['operator', 'recycler', 'municipality'])).orderBy(t.organizations.name);
  const open = rows.filter((r) => r.c.status !== 'resolved');
  const owed = rows.filter((r) => r.invoiceStatus && r.invoiceStatus !== 'paid').reduce((a, r) => a + r.c.penaltyKes, 0);
  const collected = rows.filter((r) => r.invoiceStatus === 'paid').reduce((a, r) => a + r.c.penaltyKes, 0);
  const today = new Date().toISOString().slice(0, 10);
  return (
    <>
      <PageHeader title="Enforcement" description="Cases move from notice to penalty to resolution. Every step is on the record and the operator sees it."
        actions={<FormDialog trigger="Open a case" title="Open an enforcement case" action={openCaseAction} submit="Open case" fields={[
          { name: 'targetOrgId', label: 'Organisation', type: 'select', required: true, span: 2, options: orgs.map((o) => ({ value: o.id, label: o.name })) },
          { name: 'violation', label: 'Violation', type: 'textarea', rows: 3 },
          { name: 'severity', label: 'Severity', type: 'select', required: true, value: 'minor', options: Object.entries(SEVERITY_PENALTY).map(([k, v]) => ({ value: k, label: `${k[0].toUpperCase()}${k.slice(1)} (suggested ${fmtKes(v)})` })) },
          { name: 'penaltyKes', label: 'Penalty (KES)', type: 'number', hint: 'Leave blank to use the suggested amount.' },
          { name: 'dueAt', label: 'Respond by', type: 'date' },
        ]} />} />
      <Ledger items={[
        { label: 'Open cases', value: fmtInt(open.length), tone: open.length ? 'warn' : undefined },
        { label: 'Past due date', value: fmtInt(open.filter((r) => r.c.dueAt && r.c.dueAt < today).length), tone: 'danger' },
        { label: 'Penalties outstanding', value: fmtKes(owed) }, { label: 'Penalties collected', value: fmtKes(collected), tone: 'ok' },
      ]} />
      <Section title="Cases">
        <FilteredList noun="case" className="grid gap-3" placeholder="Search case, organisation or violation"
          facets={[{ key: 'status', label: 'Status' }, { key: 'severity', label: 'Severity' }]} toggles={[{ key: 'late', label: 'Past due date' }]}
          sorts={[{ key: 'code', label: 'Newest first', dir: 'desc' }, { key: 'due', label: 'Respond-by date', dir: 'asc' }, { key: 'penalty', label: 'Highest penalty', dir: 'desc' }]}
          empty={<Panel className="text-sm text-muted">No enforcement cases.</Panel>}
          items={rows.map(({ c, org, invoiceNo, invoiceStatus }) => ({ key: c.id, text: `${c.code} ${org} ${c.violation} ${c.status} ${c.severity} ${invoiceNo ?? ''}`,
            facets: { status: c.status, severity: c.severity, late: c.status !== 'resolved' && !!c.dueAt && c.dueAt < today ? 'yes' : 'no' },
            sort: { code: c.code, due: c.dueAt ?? '9999-12-31', penalty: c.penaltyKes }, node: (
            <Panel key={c.id} className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
              <div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1"><span className="font-semibold tracking-wide">{c.code}</span><StatusBadge status={c.status} /><StatusBadge status={c.severity} /><span className="text-sm text-muted">{org}</span></div>
                <p className="mt-1.5 text-sm">{c.violation}</p>
                <p className="mt-1 text-sm text-muted">Penalty {fmtKes(c.penaltyKes)}{invoiceNo ? ` · invoice ${invoiceNo} (${invoiceStatus})` : ''}{c.dueAt ? ` · respond by ${fmtDate(c.dueAt)}` : ''}</p>
                <ol className="mt-3 grid gap-1 border-l-2 border-line pl-3 text-sm">{c.timeline.slice(-4).map((e, k) => <li key={k}><span className="text-muted">{fmtDate(e.at)}</span> · {e.event}{e.by ? <span className="text-muted"> ({e.by})</span> : null}</li>)}</ol>
              </div>
              <div className="self-start">{(CASE_FLOW[c.status] ?? []).length ? <CaseActions caseId={c.id} allowed={CASE_FLOW[c.status]} hasPenalty={c.penaltyKes > 0} /> : <p className="text-sm text-muted">{c.resolution}</p>}</div>
            </Panel>) }))} />
      </Section>
    </>
  );
}
