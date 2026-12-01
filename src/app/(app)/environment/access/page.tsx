import { requireCan } from '@/server/auth/session';
import { can } from '@/server/rbac';
import { requireActing } from '@/server/env/acting';
import { accessOverview } from '@/server/env/consultancy';
import { PageHeader, Section, Panel } from '@/components/page';
import { ActionButton } from '@/components/quick-form';
import { SecretFormDialog } from '@/components/secret-reveal';
import { Badge } from '@/components/ui/badge';
import { createShareCodeAction, endLinkAction } from '@/app/actions/environment';
import { fmtDate } from '@/lib/utils';

export const metadata = { title: 'Who can see our records' };

export default async function AccessPage() {
  const u = await requireCan('consultancy:share');
  const a = await requireActing(u);
  const ov = await accessOverview(u, a.orgId);
  return (
    <>
      <PageHeader title="Who can see our records" description={`${a.name}. A consultancy or verifier can see your environmental records only if you let it. You can end that at any time.`}
        actions={can(u.role, 'consultancy:share') && <SecretFormDialog usage="code" trigger="Create a sharing code" title="Create a sharing code" description="Give the code to the consultancy or verifier. It works once and expires in 7 days." action={createShareCodeAction} submit="Create code" fields={[{ name: 'access', label: 'Who is it for', type: 'select', required: true, value: 'write', span: 2, hint: 'A consultancy can enter and change records. A verifier can only read them and sign off reports. The person who enters the code must have the matching role.', options: [{ value: 'write', label: 'A consultancy that works on our records' }, { value: 'read', label: 'An independent verifier who checks our reports' }] }]} />} />
      <Section title="Who has access">
        {ov.links.length ? <ul className="divide-y divide-line rounded-md border border-line bg-surface">{ov.links.map((l) => (
          <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
            <span><span className="font-medium">{l.consultancy}</span> <span className="text-muted">· since {fmtDate(l.since)}</span> <Badge tone={l.access === 'read' ? 'info' : 'primary'}>{l.access === 'read' ? 'Verifier: read only' : 'Consultancy: can edit'}</Badge> {l.via === 'created' && <Badge tone="neutral">Set up by them</Badge>}</span>
            <ActionButton action={endLinkAction} values={{ id: l.id }} variant="secondary" pending="Ending">End access</ActionButton>
          </li>))}</ul>
          : <Panel className="text-sm text-muted">Nobody outside your organisation can see your records.</Panel>}
      </Section>
      <Section title="How it works"><Panel className="text-sm text-muted">
        <ul className="list-disc space-y-1 pl-5">
          <li>A sharing code lets one consultancy or one verifier link to this organisation. Codes work once, expire in 7 days, and are stored only as a fingerprint.</li>
          <li>{ov.openCodes} {ov.openCodes === 1 ? 'code is' : 'codes are'} waiting to be used.</li>
          <li>A linked consultancy can enter readings, set targets, keep the management-system records, attach files and make reports. It cannot change who has access.</li>
          <li>A verifier can read your records and reports and sign them off, or send them back. It cannot change anything else.</li>
          <li>Everything they do is written to the audit trail under their own name.</li>
          <li>Ending access takes effect at once.</li>
        </ul></Panel></Section>
    </>
  );
}
