import { Paperclip } from 'lucide-react';
import { requireCan } from '@/server/auth/session';
import { can } from '@/server/rbac';
import { requireActing } from '@/server/env/acting';
import { DOCUMENT_KINDS, registers } from '@/server/env/register';
import { ACCEPT } from '@/server/env/evidence';
import { PageHeader, Section, Panel } from '@/components/page';
import { ActionButton, FormDialog } from '@/components/quick-form';
import { Badge } from '@/components/ui/badge';
import { attachEvidenceAction, createDocumentAction, deleteDocumentAction, newDocumentVersionAction } from '@/app/actions/environment';
import { fmtDate } from '@/lib/utils';

export const metadata = { title: 'Policy and documents' };
const today = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);

export default async function DocumentsPage() {
  const u = await requireCan('env:read');
  const a = await requireActing(u);
  const write = can(u.role, 'env:write');
  const r = await registers(u, a.orgId);
  const hasPolicy = r.documents.some((d) => d.kind === 'policy');
  return (
    <>
      <PageHeader title="Policy and documents" description={`${a.name}. The environmental policy, procedures and records an auditor will ask to see, with the version and the date each is next reviewed. Attach the file itself to each entry.`}
        actions={write && <FormDialog trigger="Add a document" buttonVariant="primary" title="Add a document" action={createDocumentAction} submit="Add" fields={[
          { name: 'title', label: 'Title', placeholder: 'Environmental policy', span: 2 }, { name: 'kind', label: 'Kind', type: 'select', required: true, value: 'policy', options: Object.entries(DOCUMENT_KINDS).map(([value, label]) => ({ value, label })) }, { name: 'version', label: 'Version', value: '1.0' },
          { name: 'owner', label: 'Owner' }, { name: 'approvedOn', label: 'Approved on', type: 'date' }, { name: 'reviewDueOn', label: 'Review by', type: 'date' }, { name: 'note', label: 'Note', span: 2 }]} />} />
      {!hasPolicy && <Panel className="mb-6 text-sm"><p className="font-medium">No environmental policy listed.</p><p className="mt-1 text-muted">ISO 14001 clause 5.2 requires a documented policy, approved by top management. Add it here and attach the signed copy.</p></Panel>}
      <Section title="Document list">
        {r.documents.length ? <ul className="divide-y divide-line rounded-md border border-line bg-surface">{r.documents.map((d) => (
          <li key={d.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-4 py-3 text-sm">
            <div className="min-w-0"><p className="font-medium">{d.title} <span className="num font-normal text-muted">v{d.version}</span></p>
              <p className="text-muted">{DOCUMENT_KINDS[d.kind as keyof typeof DOCUMENT_KINDS] ?? d.kind}{d.owner ? ` · ${d.owner}` : ''}{d.approvedOn ? ` · approved ${fmtDate(d.approvedOn)}` : ''}{d.reviewDueOn ? ` · review ${fmtDate(d.reviewDueOn)}` : ''}</p>{d.note && <p className="text-muted">{d.note}</p>}</div>
            <div className="flex flex-wrap items-center gap-2">
              {d.review === 'overdue' ? <Badge tone="warn">Review due</Badge> : d.review === 'soon' ? <Badge tone="info">Review soon</Badge> : null}
              {d.files > 0 ? <Badge tone="primary"><Paperclip className="size-3" /> {d.files}</Badge> : <Badge tone="neutral">No file attached</Badge>}
              {write && <>
                <FormDialog trigger="New version" size="sm" icon={false} title={`New version of ${d.title}`} action={newDocumentVersionAction} hidden={{ id: d.id }} submit="Save" fields={[{ name: 'version', label: 'Version', value: d.version }, { name: 'approvedOn', label: 'Approved on', type: 'date', value: today() }, { name: 'reviewDueOn', label: 'Next review', type: 'date' }]} />
                <FormDialog trigger="Attach file" size="sm" icon={false} title="Attach the document" description="PDF or Word, up to 5 MB. Attach each new version; the earlier ones stay as evidence." action={attachEvidenceAction} hidden={{ entity: 'document', entityId: d.id }} submit="Attach" fields={[{ name: 'file', label: 'File', type: 'file', accept: ACCEPT }, { name: 'note', label: 'Note', placeholder: `Version ${d.version}` }]} />
                <ActionButton action={deleteDocumentAction} values={{ id: d.id }} variant="ghost" pending="Removing">Remove</ActionButton></>}
            </div>
          </li>))}</ul> : <Panel className="text-sm text-muted">No documents yet.</Panel>}
      </Section>
    </>
  );
}
