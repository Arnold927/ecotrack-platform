import { requireCan } from '@/server/auth/session';
import { getBranding } from '@/server/env/branding';
import { PageHeader, Section, Panel } from '@/components/page';
import { QuickForm } from '@/components/quick-form';
import { saveBrandingAction } from '@/app/actions/environment';
import { fmtDateTime } from '@/lib/utils';

export const metadata = { title: 'Report branding' };

export default async function BrandingPage() {
  const u = await requireCan('consultancy:manage');
  if (u.role !== 'consultant') return <><PageHeader title="Report branding" /><Panel className="text-sm text-muted">Report branding belongs to a consultancy. Open this page from a consultancy account.</Panel></>;
  const b = await getBranding(u);
  return (
    <>
      <PageHeader title="Report branding" description="Your name and logo appear at the top of every environmental report you prepare for a client, in the PDF and on the page a client opens to check it." />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <Section title="Your mark">
          <Panel>
            <QuickForm action={saveBrandingAction} submit="Save branding" resetOnSuccess={false} cols={1} fields={[
              { name: 'file', label: 'Logo', type: 'file', accept: 'image/png,image/jpeg', hint: 'PNG or JPG, up to 300 KB. A wide logo on a plain background prints best.' },
              { name: 'footerText', label: 'Line at the foot of each report', value: b.footerText, hint: 'For example your address, registration or contact. Up to 160 characters.' },
              ...(b.hasLogo ? [{ name: 'removeLogo', label: 'Remove the saved logo', type: 'checkbox' as const }] : []),
            ]} />
            {b.updatedAt && <p className="mt-3 text-xs text-muted">Last saved {fmtDateTime(b.updatedAt)}.</p>}
          </Panel>
        </Section>
        <Section title="How it will look">
          <Panel>
            <div className="flex items-center gap-3 border-b border-line pb-3">
              {b.hasLogo ? /* eslint-disable-next-line @next/next/no-img-element */ <img src="/api/branding/logo" alt={`${b.name} logo`} className="max-h-10 max-w-32 object-contain" /> : <span className="text-xs text-muted">No logo yet</span>}
              <div><p className="text-sm font-semibold text-primary">{b.name}</p><p className="text-xs text-muted">Prepared for your client</p></div>
            </div>
            {b.footerText && <p className="mt-3 text-xs text-muted">{b.footerText}</p>}
            <p className="mt-3 text-xs text-muted">Your consultancy’s name is fixed in a report when it is made. The logo and the foot line are read each time the PDF is downloaded, so a change here shows on earlier reports too. The figures never change.</p>
          </Panel>
        </Section>
      </div>
    </>
  );
}
