import { requireCan } from '@/server/auth/session';
import { listIntegrations } from '@/server/integrations/config';
import { callbackUrl } from '@/server/integrations/mpesa';
import { smsDeliveryUrl } from '@/server/integrations/sms';
import { PageHeader, Panel } from '@/components/page';
import { Badge } from '@/components/ui/badge';
import { ActionButton, QuickForm } from '@/components/quick-form';
import { saveIntegrationAction } from '@/app/actions/business';
import { testIntegrationAction } from '@/app/actions/admin';
import { fmtDateTime } from '@/lib/utils';

export const metadata = { title: 'Integrations' };

export default async function IntegrationsPage() {
  const u = await requireCan('integrations:manage');
  const list = await listIntegrations(u);
  return (
    <>
      <PageHeader title="Integrations" description="Connect M-Pesa for payments, Africa’s Talking for SMS, an email server for invitations and password resets, and the AI engine for advice tools. Anything not connected stays off or simulated, and the page says so." />
      <div className="mt-8 grid items-start gap-6 xl:grid-cols-2">
        {list.map((p) => (
          <Panel key={p.def.id}>
            <div className="mb-1 flex flex-wrap items-center justify-between gap-2"><h2 className="text-xl">{p.def.name}</h2>
              <Badge tone={p.mode === 'live' ? 'ok' : 'warn'}>{p.mode === 'live' ? `Live (${p.source === 'environment' ? 'server settings' : 'your settings'})` : p.def.offLabel}</Badge></div>
            <p className="mb-4 text-sm text-muted">{p.def.purpose}</p>
            {p.def.id === 'mpesa' && u.orgId && <p className="mb-4 break-all rounded-md border border-line bg-sunken px-3 py-2 text-sm">Safaricom is told to send payment results to <span className="num">{callbackUrl()}</span>. It must be a public https address, so set APP_URL on the server before going live.</p>}
            {p.def.id === 'africastalking' && u.orgId && <p className="mb-4 break-all rounded-md border border-line bg-sunken px-3 py-2 text-sm">For delivery confirmations, paste this into Africa’s Talking under SMS, Delivery Reports: <span className="num">{smsDeliveryUrl()}</span></p>}
            <QuickForm action={saveIntegrationAction} hidden={{ provider: p.def.id }} resetOnSuccess={false} submit="Save" fields={[
              ...p.def.fields.map((f) => f.options
                ? { name: `f_${f.key}`, label: f.label, type: 'select' as const, required: true, value: p.values[f.key] || f.options[0], options: f.options.map((o) => ({ value: o, label: o })), hint: f.hint }
                : { name: `f_${f.key}`, label: f.label, type: f.secret ? 'password' as const : 'text' as const, value: f.secret ? '' : p.values[f.key], placeholder: f.secret && p.values[f.key] ? 'Saved. Leave blank to keep it.' : undefined, hint: f.hint }),
              { name: 'enabled', label: 'Use these settings', type: 'checkbox', value: p.enabled ? 'true' : '' }]} />
            <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-line pt-4"><ActionButton action={testIntegrationAction} values={{ provider: p.def.id }} size="md">Test connection</ActionButton>
              <span className="text-sm text-muted">{p.lastCheckedAt ? `Last checked ${fmtDateTime(p.lastCheckedAt)}` : 'Testing needs the server to reach the provider over the internet.'}</span></div>
          </Panel>))}
      </div>
    </>
  );
}
