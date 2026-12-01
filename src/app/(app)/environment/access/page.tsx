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
      <PageHeader title="Who can see our records" description={`${a.name}. A consultancy can work on your environmental records only if you let it. You can end that at any time.`}
        actions={can(u.role, 'consultancy:share') && <SecretFormDialog usage="code" trigger="Create a sharing code" title="Create a sharing code" description="Give the code to your consultancy. It works once and expires in 7 days." action={createShareCodeAction} submit="Create code" fields={[]} />} />
      <Section title="Consultancies with access">
        {ov.links.length ? <ul className="divide-y divide-line rounded-md border border-line bg-surface">{ov.links.map((l) => (
          <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
            <span><span className="font-medium">{l.consultancy}</span> <span className="text-muted">· since {fmtDate(l.since)}</span> {l.via === 'created' && <Badge tone="neutral">Set up by them</Badge>}</span>
            <ActionButton action={endLinkAction} values={{ id: l.id }} variant="secondary" pending="Ending">End access</ActionButton>
          </li>))}</ul>
          : <Panel className="text-sm text-muted">No consultancy can see your records.</Panel>}
      </Section>
      <Section title="How it works"><Panel className="text-sm text-muted">
        <ul className="list-disc space-y-1 pl-5">
          <li>A sharing code lets one consultancy link to this organisation. Codes work once, expire in 7 days, and are stored only as a fingerprint.</li>
          <li>{ov.openCodes} {ov.openCodes === 1 ? 'code is' : 'codes are'} waiting to be used.</li>
          <li>A linked consultancy can enter readings, set targets, keep the management-system records, attach files and make reports. It cannot change who has access.</li>
          <li>Everything it does is written to the audit trail under its own name.</li>
          <li>Ending access takes effect at once.</li>
        </ul></Panel></Section>
    </>
  );
}
