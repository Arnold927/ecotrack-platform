import { ROLES_ASKED } from '@/server/access';
import { requestAccessAction } from '@/app/actions/public';
import { QuickForm } from '@/components/quick-form';
import { Panel } from '@/components/page';

export const metadata = { title: 'Request access' };

export default function RequestAccess() {
  return (
    <div className="mx-auto max-w-xl pt-6">
      <h1 className="text-4xl">Request access</h1>
      <p className="mt-2 text-muted">Tell us who you are and what you do with waste. We set up your organisation, add your team and, if you want, load your existing client list so you start with real data.</p>
      <Panel className="mt-8">
        <QuickForm trap="website" action={requestAccessAction} submit="Send request" pending="Sending" cols={2} fields={[
          { name: 'firstName', label: 'First name' }, { name: 'lastName', label: 'Last name' },
          { name: 'email', label: 'Work email', type: 'email', span: 2 }, { name: 'company', label: 'Organisation', span: 2 },
          { name: 'role', label: 'What best describes you?', type: 'select', required: true, value: ROLES_ASKED[0], options: ROLES_ASKED.map((r) => ({ value: r, label: r })), span: 2 },
          { name: 'comments', label: 'Anything we should know?', type: 'textarea', rows: 3 },
        ]} />
      </Panel>
    </div>
  );
}
