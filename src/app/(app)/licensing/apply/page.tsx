import { requireCan } from '@/server/auth/session';
import { PageHeader, Panel } from '@/components/page';
import { QuickForm } from '@/components/quick-form';
import { applyLicenseAction } from '@/app/actions/regulator';
import { LICENSE_TYPES } from '@/domain/regulation';
import { db, t } from '@/db';
import { eq } from 'drizzle-orm';
import { fmtKes } from '@/lib/utils';

export const metadata = { title: 'Apply for a licence' };

export default async function ApplyPage() {
  const u = await requireCan('licensing:apply');
  const fees = await db.select().from(t.feeSchedule);
  const mine = Object.entries(LICENSE_TYPES).filter(([, v]) => (v.orgs as readonly string[]).includes(u.orgType ?? ''));
  const types = mine.length ? mine : Object.entries(LICENSE_TYPES);
  void eq;
  return (
    <>
      <PageHeader back={{ href: '/licensing', label: 'Licensing' }} title="Apply for a licence" description="NEMA reviews your application. Fees are invoiced when it is approved." />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <Panel>
          <QuickForm action={applyLicenseAction} submit="Submit application" pending="Submitting" resetOnSuccess={false} fields={[
            { name: 'licenseType', label: 'Licence', type: 'select', required: true, options: types.map(([k, v]) => ({ value: k, label: v.label })) },
            { name: 'kind', label: 'Application', type: 'select', required: true, value: 'new', options: [{ value: 'new', label: 'New licence' }, { value: 'renewal', label: 'Renewal' }] },
            { name: 'activity', label: 'What will you do?', type: 'textarea', hint: 'For example: collect and transport mixed municipal waste in Kasarani and Roysambu.', rows: 3 },
            { name: 'premises', label: 'Premises or base', placeholder: 'Kasarani, Nairobi' },
            { name: 'fleetSize', label: 'Vehicles in service', type: 'number', hint: 'Transporters only.' },
            { name: 'notes', label: 'Anything else the reviewer should know', type: 'textarea', rows: 2 },
          ]} />
        </Panel>
        <Panel className="self-start text-sm">
          <h2 className="mb-2 text-xl">Fees</h2>
          <ul className="grid gap-2">{fees.filter((f) => f.key.startsWith('licence.')).map((f) => <li key={f.key} className="flex justify-between gap-3"><span>{f.label}</span><span className="num font-medium">{fmtKes(f.amountKes)}</span></li>)}</ul>
          <p className="mt-3 text-muted">Fees follow the schedule NEMA has published in this system. You will receive an invoice once the licence is approved.</p>
        </Panel>
      </div>
    </>
  );
}
