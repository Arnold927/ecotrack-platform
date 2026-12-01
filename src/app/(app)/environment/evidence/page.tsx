import { FileText } from 'lucide-react';
import { requireCan } from '@/server/auth/session';
import { can } from '@/server/rbac';
import { requireActing } from '@/server/env/acting';
import { ACCEPT, EVIDENCE_ENTITIES, listEvidence, MAX_EVIDENCE_BYTES } from '@/server/env/evidence';
import { PageHeader, Panel, EmptyState } from '@/components/page';
import { FilteredList, type ListItem } from '@/components/filtered-list';
import { ActionButton, FormDialog } from '@/components/quick-form';
import { Badge } from '@/components/ui/badge';
import { attachEvidenceAction, deleteEvidenceAction } from '@/app/actions/environment';
import { fmtDate } from '@/lib/utils';

export const metadata = { title: 'Evidence files' };
const size = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export default async function EvidencePage() {
  const u = await requireCan('env:read');
  const a = await requireActing(u);
  const write = can(u.role, 'env:write');
  const files = await listEvidence(u, a.orgId);
  const items: ListItem[] = files.map((f) => ({
    key: f.id, text: `${f.filename} ${f.note ?? ''} ${EVIDENCE_ENTITIES[f.entity as keyof typeof EVIDENCE_ENTITIES] ?? f.entity}`, facets: { entity: f.entity }, sort: { date: f.createdAt.toISOString() },
    node: (
      <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 text-sm">
        <div className="min-w-0"><a className="font-medium underline" href={`/api/evidence/${f.id}`}>{f.filename}</a>
          <p className="text-muted">{size(f.size)} · {fmtDate(f.createdAt)}{f.by ? ` · ${f.by}` : ''}{f.note ? ` · ${f.note}` : ''}</p>
          <p className="num break-all text-xs text-muted">SHA-256 {f.sha256}</p></div>
        <div className="flex items-center gap-2"><Badge tone="neutral">{EVIDENCE_ENTITIES[f.entity as keyof typeof EVIDENCE_ENTITIES] ?? f.entity}</Badge>
          {write && <ActionButton action={deleteEvidenceAction} values={{ id: f.id }} variant="ghost" pending="Deleting">Delete</ActionButton>}</div>
      </li>
    ),
  }));
  return (
    <>
      <PageHeader title="Evidence files" description={`${a.name}. Bills, meter photos, permits, audit reports and certificates kept with the records they support. Each file carries a fingerprint, so a change after upload can be seen.`}
        actions={write && <FormDialog trigger="Upload a file" buttonVariant="primary" title="Upload a file" description={`PDF, image, CSV, spreadsheet or document, up to ${MAX_EVIDENCE_BYTES / 1048576} MB.`} action={attachEvidenceAction} hidden={{ entity: 'general' }} submit="Upload" fields={[{ name: 'file', label: 'File', type: 'file', accept: ACCEPT }, { name: 'note', label: 'Note', hint: 'Optional, for example “NEMA licence 2026”.' }]} />} />
      {!files.length ? <EmptyState icon={FileText} title="No files yet" description="Upload a licence or certificate here, or attach a bill to the entry it supports on Meters and readings." /> : (
        <FilteredList list noun="file" className="divide-y divide-line rounded-md border border-line bg-surface" placeholder="Search files" pageSize={15}
          facets={[{ key: 'entity', label: 'Belongs to', labels: EVIDENCE_ENTITIES as Record<string, string> }]} sorts={[{ key: 'date', label: 'Newest first', dir: 'desc' }]}
          items={items} empty={<Panel className="text-sm text-muted">No files match.</Panel>} />
      )}
    </>
  );
}
