import Link from 'next/link';
import { FileCheck2 } from 'lucide-react';
import { requireCan } from '@/server/auth/session';
import { can } from '@/server/rbac';
import { listApplications, listLicences } from '@/server/regulator/licensing';
import { PageHeader, Ledger, Section, EmptyState } from '@/components/page';
import { DataTable } from '@/components/data-table';
import { Button } from '@/components/ui/button';
import { LICENSE_TYPES } from '@/domain/regulation';
import { fmtInt } from '@/lib/utils';

export const metadata = { title: 'Licensing' };

export default async function LicensingPage() {
  const u = await requireCan('licensing:read');
  const [apps, lics] = await Promise.all([listApplications(u), listLicences(u)]);
  const today = new Date().toISOString().slice(0, 10), soon = new Date(Date.now() + 60 * 864e5).toISOString().slice(0, 10);
  const active = lics.filter((l) => l.l.status === 'active');
  const expiring = active.filter((l) => l.l.expiresAt <= soon);
  const pending = apps.filter((a) => ['submitted', 'more_info'].includes(a.a.status));
  const regulator = can(u.role, 'licensing:decide');
  const lt = (k: string) => LICENSE_TYPES[k as keyof typeof LICENSE_TYPES]?.label ?? k;
  return (
    <>
      <PageHeader title="Licensing" description={regulator ? 'Review applications, issue licences and keep the public register current.' : 'Your licences, renewals and applications to NEMA.'}
        actions={can(u.role, 'licensing:apply') && <Button asChild variant="action"><Link href="/licensing/apply">Apply or renew</Link></Button>} />
      <Ledger items={[
        { label: 'Active licences', value: fmtInt(active.length) },
        { label: 'Expire within 60 days', value: fmtInt(expiring.length), tone: expiring.length ? 'warn' : undefined },
        { label: regulator ? 'Awaiting decision' : 'Applications in progress', value: fmtInt(pending.length), tone: pending.length && regulator ? 'primary' : undefined },
        { label: 'Expired', value: fmtInt(active.filter((l) => l.l.expiresAt < today).length), tone: 'danger' },
      ]} />
      <Section title="Applications">
        {apps.length ? (
          <DataTable dateKey="at" dateLabel="Submitted" searchPlaceholder="Search applications" filters={[{ key: 'status', label: 'Status' }, { key: 'type', label: 'Licence' }]} rowHref="/licensing/{id}" defaultSort={{ key: 'at', dir: 'desc' }}
            columns={[{ key: 'code', header: 'Reference', format: 'code' }, { key: 'org', header: 'Applicant', hideBelow: 'md' }, { key: 'type', header: 'Licence' }, { key: 'kind', header: 'Kind', hideBelow: 'md' }, { key: 'at', header: 'Submitted', format: 'date', hideBelow: 'sm' }, { key: 'status', header: 'Status', format: 'status' }]}
            rows={apps.map((r) => ({ id: r.a.id, code: r.a.code, org: r.org, type: lt(r.a.licenseType), kind: r.a.kind, at: r.a.createdAt, status: r.a.status }))} />
        ) : <EmptyState icon={FileCheck2} title="No applications yet" description={can(u.role, 'licensing:apply') ? 'Apply for a transporter, facility or disposal site licence to operate legally.' : 'Applications from operators and recyclers will appear here.'} />}
      </Section>
      <Section title="Licence register" description="Each licence has a public link anyone can use to confirm it is genuine.">
        <DataTable searchPlaceholder="Search licences" exportName="licence-register" filters={[{ key: 'type', label: 'Licence' }, { key: 'status', label: 'Status' }]} defaultSort={{ key: 'expires', dir: 'asc' }}
          columns={[{ key: 'number', header: 'Number', format: 'code' }, { key: 'org', header: 'Holder' }, { key: 'type', header: 'Licence', hideBelow: 'md' }, { key: 'issued', header: 'Issued', format: 'date', hideBelow: 'lg' }, { key: 'expires', header: 'Expires', format: 'date' }, { key: 'status', header: 'Status', format: 'status' }]}
          rows={lics.map((r) => ({ id: r.l.id, number: r.l.number, org: r.org, type: lt(r.l.licenseType), issued: r.l.issuedAt, expires: r.l.expiresAt, status: r.l.status === 'active' && r.l.expiresAt < today ? 'expired' : r.l.status }))} />
      </Section>
    </>
  );
}
