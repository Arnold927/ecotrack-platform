import Link from 'next/link';
import { LegalPage } from '@/components/legal-page';
import { legal } from '@/lib/legal';
import { localDisplay, supportPhone, supportPhone2 } from '@/lib/support';

export const metadata = { title: 'Terms of use' };
export const dynamic = 'force-dynamic';

export default function TermsPage() {
  const l = legal(); const phone = `${localDisplay(supportPhone())} or ${localDisplay(supportPhone2())}`;
  return (
    <LegalPage title="Terms of use" updated="27 October 2026">
      <section>
        <h2>About these terms</h2>
        <p>These terms are between you and {l.entity} (&ldquo;we&rdquo;), who run EcoImpact. By signing in you agree to them. If you use EcoImpact for an organisation, you confirm you may do so on its behalf. Your organisation may also have its own agreement with us, which applies first if it differs.</p>
      </section>
      <section>
        <h2>Your account</h2>
        <ul>
          <li>Keep your password and your two-step sign-in codes private. Do not share your account. You are responsible for what is done with it.</li>
          <li>Tell us straight away on {phone} if you think someone else has used your account.</li>
          <li>Give accurate information. Weights, locations and records you enter may be used for invoices, reports to regulators and verification, so they must be true.</li>
        </ul>
      </section>
      <section>
        <h2>What you may not do</h2>
        <ul>
          <li>Enter false records, alter or try to hide records, or record a pickup or delivery that did not happen.</li>
          <li>Try to see data that is not yours, bypass the access rules, or interfere with the service.</li>
          <li>Use the service to break the law, including waste, tax and data protection law.</li>
        </ul>
        <p>We may suspend an account that does this, or that puts the service or other people at risk.</p>
      </section>
      <section>
        <h2>Your data</h2>
        <p>The records you and your organisation enter remain yours. We use them to provide the service as described in the <Link href="/privacy" className="underline underline-offset-2">privacy notice</Link>. Reports and figures EcoImpact produces, such as emissions estimates, fees and payroll deductions, rely on rates and factors that can be edited and may be illustrative. Check them before you rely on them for reporting, payment or filing. They do not replace professional tax, legal or regulatory advice.</p>
      </section>
      <section>
        <h2>Availability</h2>
        <p>We work to keep EcoImpact running but cannot promise it will always be available or free of errors. Parts of it work with no signal and send data later. Actions that need a connection say so and have to be repeated. Our service targets, support hours and any service credits are set out in [your agreement or schedule].</p>
      </section>
      <section>
        <h2>Our responsibility</h2>
        <p>[To be completed by your lawyer: limits on liability, indemnity, and anything else your agreements require. Nothing in these terms limits liability that the law does not allow to be limited.]</p>
      </section>
      <section>
        <h2>Ending and changes</h2>
        <p>You may stop using EcoImpact at any time. We may change these terms or the service and will tell you in the app about changes that matter. These terms are governed by the laws of Kenya, and the courts of Kenya have jurisdiction. Questions: {l.email} or {phone}.</p>
      </section>
    </LegalPage>
  );
}
