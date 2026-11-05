import Link from 'next/link';
import { helpMessage, localDisplay, supportPhone, supportPhone2 } from '@/lib/support';
import { SupportLinks } from '@/components/support-links';
import { PrintButton } from './print-button';

export const metadata = { title: 'Field guide: working with no signal' };
export const dynamic = 'force-dynamic';

const Step = ({ n, title, children }: { n: number; title: string; children: React.ReactNode }) => (
  <li className="grid grid-cols-[2.25rem_1fr] gap-3 break-inside-avoid">
    <span className="num grid size-9 place-items-center rounded-full bg-primary text-base font-bold text-primary-fg" aria-hidden>{n}</span>
    <div><h2 className="text-lg">{title}</h2><div className="mt-1 grid gap-1.5 text-[0.95rem]">{children}</div></div>
  </li>
);

/** One page for collectors and drivers. Open it once with signal and it is kept on the phone, so it can be read with no signal too. */
export default function FieldGuidePage() {
  const phone = supportPhone(); const phone2 = supportPhone2();
  return (
    <div className="mx-auto max-w-2xl py-8">
      <div className="no-print flex items-start justify-between gap-3">
        <p className="text-sm"><Link href="/help" className="text-muted underline underline-offset-2 hover:text-ink">Help</Link></p>
        <PrintButton />
      </div>
      <h1 className="mt-4 text-3xl">Working with no signal</h1>
      <p className="mt-2 text-muted">A guide for collectors and drivers. Recording a pickup works with no signal. Everything else needs signal.</p>

      <ol className="mt-8 grid gap-6">
        <Step n={1} title="Before you leave, with signal">
          <p>Sign in. Open <strong>Collect</strong>, <strong>Collections</strong> and today&rsquo;s <strong>Routes</strong> once each. The phone keeps them so they open with no signal.</p>
          <p>On a map, press <strong>Save this map for offline</strong> if you see it. Then the map background still shows later.</p>
          <p>Look at the top bar. It should say <strong>All synced</strong>.</p>
        </Step>
        <Step n={2} title="In the field: record each pickup">
          <p>Open <strong>Collect</strong>. Choose the waste type, set the weight and press <strong>Save pickup</strong>.</p>
          <p>With no signal you will see <strong>Saved on this phone</strong>. That is correct. It will send by itself when signal returns. Nothing is lost if you close the app.</p>
          <p>The top bar shows how many are waiting, for example <strong>Offline, 3 waiting to sync</strong>.</p>
        </Step>
        <Step n={3} title="If a button says no connection">
          <p className="rounded border border-warn/40 bg-warn-soft px-3 py-2 font-medium">&ldquo;No connection. Nothing was saved. Check your signal and press the button again.&rdquo;</p>
          <p>That action was <strong>not</strong> sent. Move to where there is signal and <strong>press the button again</strong>. Do not assume it went through.</p>
        </Step>
        <Step n={4} title="When you are back in signal">
          <p>Open the app. The waiting number goes down to nothing on its own. To send now, tap the sync button in the top bar.</p>
          <p>Wait until it says <strong>All synced</strong> before you sign out, clear the browser or hand the phone to someone else.</p>
        </Step>
        <Step n={5} title="Shared phone? Sign out">
          <p>Sign out when you finish. It needs signal. It also removes the saved pages from the phone. If you cannot sign out with no signal, do it when signal returns.</p>
        </Step>
      </ol>

      <div className="mt-10 rounded-md border border-line bg-surface p-5 break-inside-avoid">
        <h2 className="text-xl">Stuck? Call <span className="num">{localDisplay(phone)}</span> or <span className="num">{localDisplay(phone2)}</span></h2>
        <p className="mt-1 text-sm text-muted">Say your name, the page you were on and what the screen said.</p>
        <SupportLinks phone={phone} phone2={phone2} message={helpMessage(null, '/help/field')} className="no-print mt-3" />
      </div>
    </div>
  );
}
