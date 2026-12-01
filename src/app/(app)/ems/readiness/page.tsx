import { Paperclip } from 'lucide-react';
import { requireCan } from '@/server/auth/session';
import { can } from '@/server/rbac';
import { requireActing } from '@/server/env/acting';
import { READINESS_KINDS, registers } from '@/server/env/register';
import { ACCEPT } from '@/server/env/evidence';
import { PageHeader, Ledger, Section, Panel } from '@/components/page';
import { ActionButton, FormDialog } from '@/components/quick-form';
import { Badge } from '@/components/ui/badge';
import { attachEvidenceAction, createReadinessAction, deleteReadinessAction } from '@/app/actions/environment';
import { fmtDate } from '@/lib/utils';

export const metadata = { title: 'Training and emergency drills' };
const today = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);

export default async function ReadinessPage() {
  const u = await requireCan('env:read');
  const a = await requireActing(u);
  const write = can(u.role, 'env:write');
  const r = await registers(u, a.orgId);
  const overdue = r.readiness.filter((x) => x.next === 'overdue').length;
  return (
    <>
      <PageHeader title="Training and emergency drills" description={`${a.name}. Who was trained, when emergency procedures were last practised, and when each is due again. ISO 14001 clauses 7.2 (competence) and 8.2 (emergency preparedness) ask for this evidence.`}
        actions={write && <FormDialog trigger="Record a session" buttonVariant="primary" title="Record training or a drill" action={createReadinessAction} submit="Save" fields={[
          { name: 'kind', label: 'Kind', type: 'select', required: true, value: 'training', options: Object.entries(READINESS_KINDS).map(([value, label]) => ({ value, label })) }, { name: 'heldOn', label: 'Held on', type: 'date', value: today() },
          { name: 'title', label: 'What it covered', placeholder: 'Spill response drill at the fuel store', span: 2 }, { name: 'participants', label: 'Who took part', type: 'textarea', span: 2 }, { name: 'headcount', label: 'Number of people', type: 'number' }, { name: 'trainer', label: 'Trainer or lead' },
          { name: 'outcome', label: 'What went well, what to fix', type: 'textarea', span: 2 }, { name: 'nextDueOn', label: 'Next one due', type: 'date', hint: 'You are reminded when it passes.' }]} />} />
      <Ledger items={[{ label: 'Last training', value: r.lastTraining ? fmtDate(r.lastTraining) : 'None yet' }, { label: 'Last emergency drill', value: r.lastDrill ? fmtDate(r.lastDrill) : 'None yet', tone: r.lastDrill ? undefined : 'warn' }, { label: 'Sessions recorded', value: String(r.readiness.length) }, { label: 'Overdue', value: String(overdue), tone: overdue ? 'warn' : undefined }]} />
      <Section title="Sessions" description="Newest first.">
        {r.readiness.length ? <ul className="divide-y divide-line rounded-md border border-line bg-surface">{r.readiness.map((x) => (
          <li key={x.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-4 py-3 text-sm">
            <div className="min-w-0"><p className="font-medium">{x.title} <span className="font-normal text-muted">· {READINESS_KINDS[x.kind as keyof typeof READINESS_KINDS]}</span></p>
              <p className="text-muted">{fmtDate(x.heldOn)}{x.headcount != null ? ` · ${x.headcount} people` : ''}{x.trainer ? ` · ${x.trainer}` : ''}{x.nextDueOn ? ` · next ${fmtDate(x.nextDueOn)}` : ''}</p>
              {x.participants && <p className="text-muted">{x.participants}</p>}{x.outcome && <p>{x.outcome}</p>}</div>
            <div className="flex flex-wrap items-center gap-2">
              {x.next === 'overdue' && <Badge tone="warn">Due again</Badge>}{x.files > 0 && <Badge tone="primary"><Paperclip className="size-3" /> {x.files}</Badge>}
              {write && <>
                <FormDialog trigger="Attach" size="sm" icon={false} title="Attach the attendance sheet or photos" action={attachEvidenceAction} hidden={{ entity: 'readiness', entityId: x.id }} submit="Attach" fields={[{ name: 'file', label: 'File', type: 'file', accept: ACCEPT }, { name: 'note', label: 'Note' }]} />
                <ActionButton action={deleteReadinessAction} values={{ id: x.id }} variant="ghost" pending="Removing">Remove</ActionButton></>}
            </div>
          </li>))}</ul> : <Panel className="text-sm text-muted">Nothing recorded yet.</Panel>}
      </Section>
    </>
  );
}
