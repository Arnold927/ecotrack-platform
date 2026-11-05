import Link from 'next/link';
import { LegalPage } from '@/components/legal-page';
import { legal } from '@/lib/legal';
import { localDisplay, supportPhone, supportPhone2 } from '@/lib/support';

export const metadata = { title: 'Privacy notice' };
export const dynamic = 'force-dynamic';

export default function PrivacyPage() {
  const l = legal(); const phone = `${localDisplay(supportPhone())} or ${localDisplay(supportPhone2())}`;
  return (
    <LegalPage title="Privacy notice" updated="27 October 2026">
      <section>
        <h2>Who we are</h2>
        <p>EcoImpact is run by {l.entity}{l.address ? `, ${l.address}` : ''} (&ldquo;we&rdquo;). We decide how your personal data is used, which makes us the data controller under the Data Protection Act, 2019 of Kenya. For privacy questions write to {l.email} or call {phone}.</p>
        <p>If you use EcoImpact through your employer or another organisation, that organisation also decides how it uses the records you create. Ask them as well.</p>
      </section>
      <section>
        <h2>What we collect</h2>
        <ul>
          <li><strong>Your account:</strong> name, email address, phone number, role, the organisation you belong to, and when you last signed in.</li>
          <li><strong>Your work in EcoImpact:</strong> pickups and weights you record, the time and place of each (the location of your phone when you save a pickup, if you allow it), routes, vehicle and facility records, reports and messages you send.</li>
          <li><strong>Payment details where used:</strong> phone numbers used for M-Pesa payments and the status of those payments. We do not see your M-Pesa PIN.</li>
          <li><strong>People and payroll records:</strong> where an organisation uses the HR and payroll features, details about its staff such as pay, tax and statutory deductions. Only that organisation&rsquo;s authorised staff can see them.</li>
          <li><strong>Security records:</strong> a log of important actions (sign-ins, changes, exports) with the time and your internet address, so that misuse can be found and traced. The log is chained so that any change to it shows up.</li>
          <li><strong>Residents and clients:</strong> if you use the community or client portal, the details you give when you report a problem or request a service.</li>
        </ul>
      </section>
      <section>
        <h2>Why we use it</h2>
        <ul>
          <li>To run your account and the waste tracking, billing, payroll and reporting you use EcoImpact for.</li>
          <li>To keep the service secure and to detect misuse.</li>
          <li>To send messages about your account and your work, such as invitations, password resets, invoices and reminders, by email or SMS.</li>
          <li>To meet legal duties, for example the records that waste regulators and tax authorities require.</li>
        </ul>
        <p>We do not sell personal data and we do not use it for advertising.</p>
      </section>
      <section>
        <h2>Who else handles it</h2>
        <p>We use other companies to run parts of the service. They receive only what that part needs.</p>
        <ul>
          <li>Our hosting and database providers, who store the data and run the service for us.</li>
          <li>Safaricom (M-Pesa), when you pay or receive a payment through the service.</li>
          <li>Africa&rsquo;s Talking, to send SMS, and our email provider, to send email.</li>
          <li>Anthropic, only if your organisation switches on the AI assistant: the question you ask and the records needed to answer it are sent to produce the answer.</li>
          <li>Your organisation&rsquo;s administrators and, where the law requires it, regulators and authorities.</li>
        </ul>
        <p>If personal data is processed outside Kenya, we do it only with the safeguards the Data Protection Act requires.</p>
      </section>
      <section>
        <h2>How long we keep it</h2>
        <p>We keep records for as long as your account is active and afterwards for as long as the law or tax rules require it. The security log is kept only for as long as it is needed to keep the service safe. After that we delete the data or remove what identifies you.</p>
      </section>
      <section>
        <h2>How we protect it</h2>
        <ul>
          <li>Connections are encrypted. Passwords are stored as one-way hashes, never as text.</li>
          <li>Administrators and finance staff must use two-step sign-in. Anyone can turn it on.</li>
          <li>People only see what their role allows, and what belongs to their own organisation.</li>
          <li>Backups are taken regularly and kept securely.</li>
        </ul>
        <p>No system is perfectly safe. If a breach is likely to harm you we will tell you and the Data Protection Commissioner within the time the law sets.</p>
      </section>
      <section>
        <h2>Your rights</h2>
        <p>You may ask to see the personal data we hold about you, to have it corrected, to have it deleted, to object to some uses, or to receive a copy. Write to {l.email}. We will reply within the time the Data Protection Act sets. Some records must be kept by law, and we will tell you if that applies.</p>
        <p>If you are not happy with our answer, you can complain to the Office of the Data Protection Commissioner of Kenya (odpc.go.ke).</p>
      </section>
      <section>
        <h2>Cookies and storage on your device</h2>
        <p>EcoImpact uses one cookie to keep you signed in. It is needed for the service to work, and it ends when you sign out or after 12 hours. We also store your theme choice, your menu state and, on phones, pickups waiting to be sent and recently opened pages, so the app works with a weak signal. Signing out removes the saved pages. We do not use advertising or tracking cookies.</p>
      </section>
      <section>
        <h2>Changes</h2>
        <p>If we change this notice in a way that matters, we will tell you in the app. The date at the top shows the latest version. See also the <Link href="/terms" className="underline underline-offset-2">terms of use</Link>.</p>
      </section>
    </LegalPage>
  );
}
