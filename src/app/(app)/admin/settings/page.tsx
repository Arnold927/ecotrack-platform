import { requireCan } from '@/server/auth/session';
import { loadSettings } from '@/server/admin/settings';
import { PageHeader, Panel, EmptyState } from '@/components/page';
import { QuickForm } from '@/components/quick-form';
import { saveSettingsAction } from '@/app/actions/admin';
import { Settings } from 'lucide-react';

import { BandsEditor } from './bands-editor';

export const metadata = { title: 'Settings' };

export default async function SettingsPage() {
  const u = await requireCan('settings:manage');
  const s = await loadSettings(u);
  if (!s) return <><PageHeader title="Settings" /><EmptyState icon={Settings} title="Open this from an organisation account" description="Settings belong to an organisation, not the platform." /></>;
  const { org, rates, defaults } = s;
  const hasPayroll = u.orgType === 'operator' || u.orgType === 'recycler';
  const pct = (v: number | undefined) => (v === undefined ? '' : String(Math.round(v * 10000) / 100));
  return (
    <>
      <PageHeader title="Settings" description="Your organisation’s details, tax and approval rules." />
      <Panel className="mt-8 max-w-3xl">
        <QuickForm action={saveSettingsAction} resetOnSuccess={false} submit="Save settings" fields={[
          { name: 'name', label: 'Organisation name', value: org.name, span: 2 },
          { name: 'address', label: 'Address', value: org.address ?? '' }, { name: 'county', label: 'County', value: org.county ?? '' },
          { name: 'phone', label: 'Phone', type: 'tel', value: org.phone ?? '' }, { name: 'email', label: 'Email', type: 'email', value: org.email ?? '' },
          { name: 'kraPin', label: 'KRA PIN', value: org.kraPin ?? '' }, { name: 'licenseNo', label: 'NEMA licence number', value: org.licenseNo ?? '' },
          ...(hasPayroll ? [
            { name: 'vatPct', label: 'VAT rate on invoices (%)', type: 'number' as const, value: s.vatPct ?? '', hint: 'Blank uses 16%. Confirm your rate with your tax adviser.' },
            { name: 'autoBilling', label: 'Prepare monthly invoices automatically', type: 'select' as const, required: true, value: s.autoBilling ? 'on' : 'off', options: [{ value: 'on', label: 'On' }, { value: 'off', label: 'Off' }], hint: 'On the 1st, a draft invoice is made for each client for the month just ended. Finance reviews and sends them; nothing reaches a client by itself.' },
            { name: 'autoReminders', label: 'Remind clients about overdue invoices', type: 'select' as const, required: true, value: s.autoReminders ? 'on' : 'off', options: [{ value: 'on', label: 'On' }, { value: 'off', label: 'Off' }], hint: 'Email and text at 7, 14 and 30 days past the due date, once each.' },
            { name: 'billApprovalThreshold', label: 'Two approvals needed from (KES)', type: 'number' as const, value: s.billApprovalThreshold ?? '', hint: 'Supplier bills at or above this need two people to approve. Blank uses 50,000.' },
            { name: 'nssfRatePct', label: 'NSSF rate (%)', type: 'number' as const, value: pct(rates.nssfRate), placeholder: pct(defaults.nssfRate), hint: 'Payroll rates: leave blank to use the built-in rates shown. Check them with KRA, NSSF and SHA.' },
            { name: 'nssfUpperLimit', label: 'NSSF upper earnings limit (KES)', type: 'number' as const, value: rates.nssfUpperLimit ?? '', placeholder: String(defaults.nssfUpperLimit) },
            { name: 'shifRatePct', label: 'SHIF rate (%)', type: 'number' as const, value: pct(rates.shifRate), placeholder: pct(defaults.shifRate) },
            { name: 'shifMinimum', label: 'SHIF minimum (KES a month)', type: 'number' as const, value: rates.shifMinimum ?? '', placeholder: String(defaults.shifMinimum) },
            { name: 'housingRatePct', label: 'Housing levy rate (%)', type: 'number' as const, value: pct(rates.housingRate), placeholder: pct(defaults.housingRate) },
            { name: 'personalRelief', label: 'Personal relief (KES a month)', type: 'number' as const, value: rates.personalRelief ?? '', placeholder: String(defaults.personalRelief) },
          ] : [])]} />
      </Panel>
      {hasPayroll && (
        <Panel className="mt-6 max-w-3xl">
          <h2 className="mb-3 text-xl">PAYE tax bands</h2>
          <BandsEditor initial={rates.paye ?? defaults.paye} custom={!!rates.paye} />
        </Panel>
      )}
    </>
  );
}
