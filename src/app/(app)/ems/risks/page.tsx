import { requireCan } from '@/server/auth/session';
import { can } from '@/server/rbac';
import { requireActing } from '@/server/env/acting';
import { HIGH_RISK_FROM, RISK_KINDS, RISK_STATUS, registers } from '@/server/env/register';
import { ACCEPT } from '@/server/env/evidence';
import { PageHeader, Ledger, Section, Panel } from '@/components/page';
import { ActionButton, FormDialog } from '@/components/quick-form';
import { Badge } from '@/components/ui/badge';
import { attachEvidenceAction, createRiskAction, deleteRiskAction, setRiskStatusAction } from '@/app/actions/environment';
import { fmtDate } from '@/lib/utils';

export const metadata = { title: 'Risks and opportunities' };
const scale = [1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: String(n) }));

export default async function RisksPage() {
  const u = await requireCan('env:read');
  const a = await requireActing(u);
  const write = can(u.role, 'env:write');
  const r = await registers(u, a.orgId);
  const open = r.risks.filter((x) => x.status === 'open' || x.status === 'treated');
  return (
    <>
      <PageHeader title="Risks and opportunities" description={`${a.name}. What could stop your environmental system achieving what it intends, and what could help it. Likelihood times impact of ${HIGH_RISK_FROM} or more is treated as high. This line is a starting rule; use your own if your procedure sets one.`}
        actions={write && <FormDialog trigger="Add a risk or opportunity" buttonVariant="primary" title="Add a risk or opportunity" action={createRiskAction} submit="Add" fields={[
          { name: 'kind', label: 'Kind', type: 'select', required: true, value: 'risk', options: Object.entries(RISK_KINDS).map(([value, label]) => ({ value, label })) }, { name: 'title', label: 'In a few words', placeholder: 'Borehole licence not renewed in time' },
          { name: 'description', label: 'Detail', type: 'textarea', span: 2 }, { name: 'likelihood', label: 'Likelihood (1 to 5)', type: 'select', required: true, value: '3', options: scale }, { name: 'impact', label: 'Impact (1 to 5)', type: 'select', required: true, value: '3', options: scale },
          { name: 'action', label: 'What you will do about it', type: 'textarea', span: 2 }, { name: 'owner', label: 'Who looks after it' }, { name: 'reviewOn', label: 'Review on', type: 'date' }]} />} />
      <Ledger items={[{ label: 'Open risks and opportunities', value: String(open.length) }, { label: 'High', value: String(open.filter((x) => x.high).length), tone: open.some((x) => x.high) ? 'warn' : undefined }, { label: 'Overdue for review', value: String(open.filter((x) => x.reviewState === 'overdue').length), tone: open.some((x) => x.reviewState === 'overdue') ? 'warn' : undefined }]} />
      <Section title="Register" description="Highest score first.">
        {r.risks.length ? <ul className="divide-y divide-line rounded-md border border-line bg-surface">{r.risks.map((x) => (
          <li key={x.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-4 py-3 text-sm">
            <div className="min-w-0"><p className="font-medium">{x.title} <span className="font-normal text-muted">· {RISK_KINDS[x.kind as keyof typeof RISK_KINDS]}</span></p>
              {x.description && <p className="text-muted">{x.description}</p>}{x.action && <p>Action: {x.action}</p>}
              <p className="text-muted">{x.owner ? `${x.owner} · ` : ''}{x.reviewOn ? `review ${fmtDate(x.reviewOn)}${x.reviewState === 'overdue' ? ', overdue' : ''}` : 'no review date'}</p></div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={x.kind === 'opportunity' ? 'info' : x.high ? 'danger' : 'neutral'}>{x.high ? 'High' : 'Lower'} · {x.score}</Badge><Badge tone={x.status === 'open' ? 'warn' : x.status === 'closed' ? 'neutral' : 'ok'}>{RISK_STATUS[x.status as keyof typeof RISK_STATUS]}</Badge>
              {write && <>
                {x.status === 'open' && <ActionButton action={setRiskStatusAction} values={{ id: x.id, status: 'treated' }} pending="Saving">Being treated</ActionButton>}
                {x.status !== 'closed' && <ActionButton action={setRiskStatusAction} values={{ id: x.id, status: 'closed' }} variant="ghost" pending="Saving">Close</ActionButton>}
                <FormDialog trigger="Attach" size="sm" icon={false} title="Attach a file" action={attachEvidenceAction} hidden={{ entity: 'risk', entityId: x.id }} submit="Attach" fields={[{ name: 'file', label: 'File', type: 'file', accept: ACCEPT }, { name: 'note', label: 'Note' }]} />
                <ActionButton action={deleteRiskAction} values={{ id: x.id }} variant="ghost" pending="Removing">Remove</ActionButton></>}
            </div>
          </li>))}</ul> : <Panel className="text-sm text-muted">Nothing listed yet. ISO 14001 clause 6.1 asks you to consider the risks and opportunities from your aspects, your legal requirements, and the context you operate in.</Panel>}
      </Section>
    </>
  );
}
