import { requireUser } from '@/server/auth/session';
import { PageHeader, Panel, KeyValue } from '@/components/page';
import { QuickForm } from '@/components/quick-form';
import { changePasswordAction } from '@/app/actions/admin';
import { ROLE_LABEL } from '@/server/rbac';
import { setupDetails, twoFactorStatus } from '@/server/auth/two-factor';
import { TwoFactorPanel } from '@/components/two-factor-panel';
import { roleRecommendsTwoFactor } from '@/server/auth/two-factor-policy';
import { can } from '@/server/rbac';
import { emailPreference, smsSettings } from '@/server/env/alerts';
import { setAlertEmailsAction, setAlertSmsAction } from '@/app/actions/environment';

export const metadata = { title: 'Your account' };

export default async function AccountPage({ searchParams }: { searchParams: Promise<{ recovery?: string }> }) {
  const sp = await searchParams;
  const u = await requireUser();
  const tf = await twoFactorStatus(u.id);
  const setup = tf.enabled ? null : await setupDetails(u.id);
  // Only people who manage a business's environmental records are sent the reminders, so only they see the switch.
  const manages = can(u.role, 'env:write') && !!u.orgId && u.orgType !== 'consultant';
  const emailOn = manages ? await emailPreference(u.id) : false;
  const sms = manages ? await smsSettings(u.id) : { phone: null, on: false };
  return (
    <>
      <PageHeader title="Your account" />
      <div className="mt-8 grid max-w-4xl items-start gap-6 md:grid-cols-2">
        <Panel>
          <h2 className="mb-3 text-xl">Your details</h2>
          <KeyValue cols={1} items={[{ label: 'Name', value: u.name }, { label: 'Email', value: u.email }, { label: 'Role', value: ROLE_LABEL[u.role] }, { label: 'Organisation', value: u.orgName ?? 'EcoImpact platform' }]} />
        </Panel>
        <Panel>
          <h2 className="mb-3 text-xl">Change password</h2>
          <QuickForm action={changePasswordAction} cols={1} submit="Change password" pending="Changing" fields={[{ name: 'current', label: 'Current password', type: 'password' }, { name: 'next', label: 'New password', type: 'password', hint: 'At least 10 characters, with letters and numbers.' }, { name: 'confirm', label: 'New password again', type: 'password' }]} />
        </Panel>
        {manages && (
          <Panel className="md:col-span-2">
            <h2 className="mb-1 text-xl">Email reminders</h2>
            <p className="mb-3 text-sm text-muted">Once a day, if something new needs attention for {u.orgName}, such as a permit about to expire, an overdue corrective action, a meter that has gone quiet or a handover nobody has confirmed, you are sent one email listing it. Each item is emailed once. The same list is always on your environment page.</p>
            <QuickForm action={setAlertEmailsAction} cols={1} submit="Save" pending="Saving" resetOnSuccess={false} fields={[{ name: 'on', label: `Email me these reminders at ${u.email}`, type: 'checkbox', value: emailOn ? 'true' : '' }]} />
          </Panel>
        )}
        {manages && (
          <Panel className="md:col-span-2">
            <h2 className="mb-1 text-xl">Text-message alerts</h2>
            <p className="mb-3 text-sm text-muted">For things that cannot wait: something that has already expired or is overdue, or a permit that expires within a week. You get at most one text a day for {u.orgName}, naming the items and linking to them. Everything else stays in the email and on your environment page.{!sms.phone && ' Add your mobile number to start receiving them.'}</p>
            <QuickForm action={setAlertSmsAction} cols={1} submit="Save" pending="Saving" resetOnSuccess={false} fields={[
              { name: 'phone', label: 'Mobile number', type: 'tel', value: sms.phone ? (sms.phone.startsWith('+') ? sms.phone : `+${sms.phone}`) : '', placeholder: '0759 123 456', hint: 'A Kenyan mobile number. Leave it empty to remove it.' },
              { name: 'on', label: 'Text me urgent items', type: 'checkbox', value: sms.on ? 'true' : '' },
            ]} />
          </Panel>
        )}
        <Panel className="md:col-span-2">
          <h2 className="mb-3 text-xl">Two-step sign-in</h2>
          <TwoFactorPanel enabled={tf.enabled} since={tf.since ? tf.since.toISOString() : null} recoveryLeft={tf.recoveryLeft} required={tf.required} recommended={roleRecommendsTwoFactor(u.role)} setup={setup} roleLabel={ROLE_LABEL[u.role]} justUsedRecovery={sp.recovery === 'used'} />
        </Panel>
      </div>
    </>
  );
}
