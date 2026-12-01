import { Paperclip } from 'lucide-react';
import { requireCan } from '@/server/auth/session';
import { can } from '@/server/rbac';
import { requireActing } from '@/server/env/acting';
import { OBLIGATION_KINDS, registers } from '@/server/env/register';
import { ACCEPT } from '@/server/env/evidence';
import { PageHeader, Ledger, Section, Panel } from '@/components/page';
import { ActionButton, FormDialog } from '@/components/quick-form';
import { Badge } from '@/components/ui/badge';
import { attachEvidenceAction, createObligationAction, renewObligationAction, retireObligationAction, reviewObligationAction } from '@/app/actions/environment';
import { fmtDate } from '@/lib/utils';

export const metadata = { title: 'Legal and other requirements' };
const opts = (o: Record<string, string>) => Object.entries(o).map(([value, label]) => ({ value, label }));

export default async function LegalPage() {
  const u = await requireCan('env:read');
  const a = await requireActing(u);
  const write = can(u.role, 'env:write');
  const r = await registers(u, a.orgId);
  const active = r.obligations.filter((o) => o.status === 'active');
  const expired = active.filter((o) => o.expiry === 'overdue').length, soon = active.filter((o) => o.expiry === 'soon').length, review = active.filter((o) => o.reviewState === 'overdue').length;
  return (
    <>
      <PageHeader title="Legal and other requirements" description={`${a.name}. The laws, permits, licences and commitments that apply to you, with the dates that matter. You are reminded 30 days before a permit expires. The platform keeps the register; it does not tell you what the law requires.`}
        actions={write && <FormDialog trigger="Add a requirement" buttonVariant="primary" title="Add a requirement or permit" action={createObligationAction} submit="Add" fields={[
          { name: 'kind', label: 'Kind', type: 'select', required: true, value: 'permit', options: opts(OBLIGATION_KINDS) }, { name: 'title', label: 'Name', placeholder: 'NEMA effluent discharge licence', span: 2 },
          { name: 'authority', label: 'Authority', placeholder: 'NEMA, county government' }, { name: 'reference', label: 'Reference or number' },
          { name: 'requirement', label: 'What it requires', type: 'textarea', span: 2 }, { name: 'appliesTo', label: 'Applies to', placeholder: 'Main factory', span: 2 },
          { name: 'issuedOn', label: 'Issued', type: 'date' }, { name: 'expiresOn', label: 'Expires', type: 'date', hint: 'Leave empty if it does not expire.' },
          { name: 'reviewEveryMonths', label: 'Review every (months)', type: 'number', hint: 'For laws and commitments with no expiry.' }, { name: 'owner', label: 'Who looks after it' }]} />} />
      <Ledger items={[{ label: 'Requirements in force', value: String(active.length) }, { label: 'Expired', value: String(expired), tone: expired ? 'danger' : undefined }, { label: `Expiring within 30 days`, value: String(soon), tone: soon ? 'warn' : undefined }, { label: 'Overdue for review', value: String(review), tone: review ? 'warn' : undefined }]} />
      <Section title="Register">
        {r.obligations.length ? <ul className="divide-y divide-line rounded-md border border-line bg-surface">{r.obligations.map((o) => (
          <li key={o.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-4 py-3 text-sm">
            <div className="min-w-0">
              <p className="font-medium">{o.title} <span className="font-normal text-muted">· {OBLIGATION_KINDS[o.kind as keyof typeof OBLIGATION_KINDS] ?? o.kind}</span></p>
              <p className="text-muted">{[o.authority, o.reference, o.appliesTo, o.owner].filter(Boolean).join(' · ')}</p>
              {o.requirement && <p className="mt-0.5">{o.requirement}</p>}
              <p className="text-muted">{o.issuedOn ? `Issued ${fmtDate(o.issuedOn)}` : ''}{o.expiresOn ? `${o.issuedOn ? ' · ' : ''}${o.expiry === 'overdue' ? 'Expired' : 'Expires'} ${fmtDate(o.expiresOn)}` : ''}{o.reviewDue ? ` · review due ${fmtDate(o.reviewDue)}` : ''}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {o.status === 'retired' ? <Badge tone="neutral">No longer applies</Badge> : o.expiry === 'overdue' ? <Badge tone="danger">Expired</Badge> : o.expiry === 'soon' ? <Badge tone="warn">Expires soon</Badge> : o.reviewState === 'overdue' ? <Badge tone="warn">Review due</Badge> : <Badge tone="ok">In force</Badge>}
              {o.files > 0 && <Badge tone="primary"><Paperclip className="size-3" /> {o.files}</Badge>}
              {write && o.status === 'active' && <>
                {o.expiresOn && <FormDialog trigger="Renew" size="sm" icon={false} title={`Renew ${o.title}`} description="Enter the new expiry date. Reminders then follow it." action={renewObligationAction} hidden={{ id: o.id }} submit="Save" fields={[{ name: 'expiresOn', label: 'New expiry date', type: 'date' }, { name: 'reference', label: 'New reference (if it changed)' }]} />}
                <ActionButton action={reviewObligationAction} values={{ id: o.id }} pending="Saving">Reviewed</ActionButton>
                <FormDialog trigger="Attach" size="sm" icon={false} title="Attach the permit or evidence of compliance" description="PDF, image or document, up to 5 MB." action={attachEvidenceAction} hidden={{ entity: 'obligation', entityId: o.id }} submit="Attach" fields={[{ name: 'file', label: 'File', type: 'file', accept: ACCEPT }, { name: 'note', label: 'Note' }]} />
                <ActionButton action={retireObligationAction} values={{ id: o.id }} variant="ghost" pending="Saving">No longer applies</ActionButton></>}
            </div>
          </li>))}</ul> : <Panel className="text-sm text-muted">Nothing listed yet. Start with your operating licences and permits, then the main environmental laws for your sector.</Panel>}
      </Section>
    </>
  );
}
