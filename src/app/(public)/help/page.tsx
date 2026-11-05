import Link from 'next/link';
import { getUser } from '@/server/auth/session';
import { ROLE_LABEL } from '@/server/rbac';
import { helpMessage, localDisplay, supportEmail, supportPhone, supportPhone2 } from '@/lib/support';
import { SupportLinks } from '@/components/support-links';
import { homeFor } from '@/lib/nav';

export const metadata = { title: 'Get help' };
export const dynamic = 'force-dynamic';

export default async function HelpPage() {
  const u = await getUser().catch(() => null);
  const phone = supportPhone(); const phone2 = supportPhone2(); const email = supportEmail();
  const msg = helpMessage(u ? { name: u.name, role: ROLE_LABEL[u.role], org: u.orgName } : null, null);
  return (
    <div className="mx-auto max-w-2xl py-8">
      <h1 className="text-3xl">Get help</h1>
      <p className="mt-2 text-muted">Something not working? Call or message us on <span className="num font-medium text-ink">{localDisplay(phone)}</span> or <span className="num font-medium text-ink">{localDisplay(phone2)}</span>, or write to <a href={`mailto:${email}`} className="font-medium text-ink underline underline-offset-2">{email}</a>. Tell us what you were doing and what you saw on the screen.</p>
      <SupportLinks phone={phone} phone2={phone2} email={email} message={msg} size="lg" className="mt-5" />

      <h2 className="mt-12 text-xl">Common problems</h2>
      <dl className="mt-4 grid gap-5">
        <div><dt className="font-medium">I cannot sign in</dt><dd className="mt-1 text-sm text-muted">Check the email address, then use <Link href="/forgot" className="underline underline-offset-2">Forgot your password</Link>. After five wrong tries the account is paused for 15 minutes. If your account is suspended, your administrator can re-activate it.</dd></div>
        <div><dt className="font-medium">It asks for a code and I have lost my phone</dt><dd className="mt-1 text-sm text-muted">Type one of the recovery codes you saved when you set up two-step sign-in. Each works once. If you have none, ask your administrator to reset your two-step sign-in, or call us.</dd></div>
        <div><dt className="font-medium">I have no signal in the field</dt><dd className="mt-1 text-sm text-muted">Pickups you record are kept on the phone and sent when signal returns. Read the <Link href="/help/field" className="underline underline-offset-2">field guide</Link>: it is a one-page card for collectors and drivers, and it also works with no signal once you have opened it.</dd></div>
        <div><dt className="font-medium">A button says &ldquo;No connection. Nothing was saved&rdquo;</dt><dd className="mt-1 text-sm text-muted">The phone had no signal at that moment, so that action was not sent. Move to where there is signal and press the button again. Only recording a pickup can be done with no signal.</dd></div>
        <div><dt className="font-medium">I see &ldquo;Something went wrong&rdquo;</dt><dd className="mt-1 text-sm text-muted">Your data is safe. Press Try again. If it keeps happening, call us and read out the reference shown under the message.</dd></div>
        <div><dt className="font-medium">The map shows a grey grid</dt><dd className="mt-1 text-sm text-muted">The map background could not load. The list of places under the map still works. It usually clears when the connection improves.</dd></div>
      </dl>
      <p className="mt-12 text-sm"><Link href={u ? homeFor(u.role) : '/login'} className="text-muted underline underline-offset-2 hover:text-ink">{u ? 'Back to EcoImpact' : 'Back to sign in'}</Link></p>
    </div>
  );
}
