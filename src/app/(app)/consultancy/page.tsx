import { Briefcase } from 'lucide-react';
import { requireCan } from '@/server/auth/session';
import { portfolio } from '@/server/env/consultancy';
import { PageHeader, Section, Panel, EmptyState } from '@/components/page';
import { ActionButton, FormDialog } from '@/components/quick-form';
import { Badge } from '@/components/ui/badge';
import { createClientAction, endLinkAction, openClientAction, redeemCodeAction } from '@/app/actions/environment';
import { fmtDate } from '@/lib/utils';

export const metadata = { title: 'Clients' };

export default async function ConsultancyPage() {
  const u = await requireCan('consultancy:manage');
  const rows = await portfolio(u);
  const TYPE: Record<string, string> = { business: 'Business', operator: 'Waste operator', recycler: 'Recycler', consultant: 'Consultancy' };
  const admin = u.role === 'platform_admin';
  return (
    <>
      <PageHeader title="Clients" description={admin ? 'Every active organisation, for support and checking.' : `${u.orgName}. The organisations you manage environmental records for. Open one to work in its records.`}
        actions={!admin && <>
          <FormDialog trigger="Set up a client" buttonVariant="primary" title="Set up a client" description="Creates their workspace and links it to you. Add a manager’s email to invite them to take it over." action={createClientAction} submit="Create workspace" fields={[
            { name: 'name', label: 'Client name', span: 2 }, { name: 'county', label: 'County' }, { name: 'address', label: 'Address or area' },
            { name: 'managerEmail', label: 'Manager’s email', type: 'email', span: 2, hint: 'Optional. They get an invitation.' }]} />
          <FormDialog trigger="Enter a client’s code" title="Enter a sharing code" description="A client that already uses the platform creates a code under “Who can see our records”." action={redeemCodeAction} submit="Link client" fields={[{ name: 'code', label: 'Sharing code', span: 2 }]} />
        </>} />
      {!rows.length ? <EmptyState icon={Briefcase} title="No clients yet" description="Set up a workspace for a client, or enter a code a client has given you." /> : (
        <Section>
          <ul className="grid gap-4 lg:grid-cols-2">{rows.map((c) => (
            <li key={c.orgId}><Panel className="h-full">
              <div className="flex items-start justify-between gap-3"><div><h2 className="text-lg">{c.name}</h2><p className="text-sm text-muted">{TYPE[c.type] ?? c.type}{c.county ? ` · ${c.county}` : ''}{c.since ? ` · since ${fmtDate(c.since)}` : ''}</p></div>
                {c.overdueFindings > 0 ? <Badge tone="danger">{c.overdueFindings} overdue</Badge> : c.stale ? <Badge tone="warn">No recent entries</Badge> : <Badge tone="ok">Up to date</Badge>}</div>
              <dl className="mt-3 grid grid-cols-3 gap-2 text-sm">
                <div><dt className="text-muted">Sites</dt><dd className="num text-base">{c.sites}</dd></div>
                <div><dt className="text-muted">Targets</dt><dd className="num text-base">{c.targets}</dd></div>
                <div><dt className="text-muted">Open findings</dt><dd className="num text-base">{c.openFindings}</dd></div>
              </dl>
              <p className="mt-2 text-sm text-muted">Last entry {c.lastEntry ? fmtDate(c.lastEntry) : 'none yet'} · last report {c.lastReport ? fmtDate(c.lastReport) : 'none yet'}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <ActionButton action={openClientAction} values={{ orgId: c.orgId }} variant="primary" pending="Opening">Open workspace</ActionButton>
                {c.linkId && <ActionButton action={endLinkAction} values={{ id: c.linkId }} variant="ghost" pending="Ending">End link</ActionButton>}
              </div>
            </Panel></li>))}</ul>
        </Section>
      )}
    </>
  );
}
