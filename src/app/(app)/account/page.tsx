import { requireUser } from '@/server/auth/session';
import { PageHeader, Panel, KeyValue } from '@/components/page';
import { QuickForm } from '@/components/quick-form';
import { changePasswordAction } from '@/app/actions/admin';
import { ROLE_LABEL } from '@/server/rbac';
import { setupDetails, twoFactorStatus } from '@/server/auth/two-factor';
import { TwoFactorPanel } from '@/components/two-factor-panel';
import { roleRecommendsTwoFactor } from '@/server/auth/two-factor-policy';

export const metadata = { title: 'Your account' };

export default async function AccountPage({ searchParams }: { searchParams: Promise<{ recovery?: string }> }) {
  const sp = await searchParams;
  const u = await requireUser();
  const tf = await twoFactorStatus(u.id);
  const setup = tf.enabled ? null : await setupDetails(u.id);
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
        <Panel className="md:col-span-2">
          <h2 className="mb-3 text-xl">Two-step sign-in</h2>
          <TwoFactorPanel enabled={tf.enabled} since={tf.since ? tf.since.toISOString() : null} recoveryLeft={tf.recoveryLeft} required={tf.required} recommended={roleRecommendsTwoFactor(u.role)} setup={setup} roleLabel={ROLE_LABEL[u.role]} justUsedRecovery={sp.recovery === 'used'} />
        </Panel>
      </div>
    </>
  );
}
