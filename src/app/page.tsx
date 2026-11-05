import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getUser } from '@/server/auth/session';
import { homeFor } from '@/lib/nav';
import { Wordmark } from '@/components/logo';
import { ThemeToggle } from '@/components/shell/theme';
import { ChainRibbon } from '@/components/chain-ribbon';
import { Qr } from '@/components/qr';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/form';
import { cn } from '@/lib/utils';

export const metadata = {
  title: 'EcoImpact: every kilogram of waste, on the record',
  description: 'Chain-of-custody records for urban waste in Kenya, from the kerb to the recycler, checked by someone other than the person who wrote them.',
};

const BUYERS = [
  { who: 'Collectors and recyclers', pain: 'Loads go out, tonnes are claimed, and nobody can prove which is which. Clients dispute invoices and regulators ask for paperwork you do not have.', gets: 'Route plans, tags and manifests that work on a phone, weighbridge entries, invoices with M-Pesa collection, payroll and fleet in the same place.' },
  { who: 'Counties and NEMA', pain: 'Landfill limits and recovery targets are reported by the people being measured.', gets: 'Licences, inspections, enforcement and a live view of every load, with a record trail nobody can quietly edit.' },
  { who: 'Producers and PROs', pain: 'Extended producer responsibility means proving your packaging was recovered, not buying a certificate you cannot check.', gets: 'Targets by material, recovery credits traced to weighed, verified loads, and fees worked out from what was actually proven.' },
  { who: 'NGOs and funders', pain: 'Impact reports are written after the fact and rarely tie back to a kilogram.', gets: 'Informal collectors paid on verified weight, and reports with a public check link and QR that anyone can open.' },
];

const STEPS = [
  { t: 'Collect and tag', d: 'The collector scans the pickup and a tag is made on the phone, even with no signal. It carries the source, waste stream and a check code.' },
  { t: 'Manifest', d: 'Tagged loads are grouped onto a manifest for one vehicle and one destination. The driver and the receiver both sign it.' },
  { t: 'Weigh in', d: 'At the facility the weighbridge reading is recorded against the manifest. A gap between collected and received weight is flagged, not hidden.' },
  { t: 'Process', d: 'The recycler records what each load became: recovered material, residue and what went to landfill.' },
  { t: 'Verify', d: 'A regulator or a municipal officer, who does not work for the recycler, confirms the record. Only then does it count toward a credit or a report.' },
];

export default async function Landing() {
  const u = await getUser();
  if (u) redirect(homeFor(u.role));

  return (
    <div className="min-h-dvh bg-bg">
      <header className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <Link href="/" aria-label="EcoImpact home"><Wordmark /></Link>
        <nav aria-label="Main" className="flex items-center gap-1 text-sm">
          <a href="#who" className="hidden rounded px-3 py-2 text-muted hover:text-ink sm:block">Who it is for</a>
          <a href="#proof" className="hidden rounded px-3 py-2 text-muted hover:text-ink sm:block">How a kilo is proven</a>
          <Link href="/verify" className="hidden rounded px-3 py-2 text-muted hover:text-ink md:block">Check a record</Link>
          <Link href="/login" className={cn(buttonVariants({ variant: 'ghost' }))}>Sign in</Link>
          <ThemeToggle />
        </nav>
      </header>

      <main id="main" tabIndex={-1} className="focus:outline-none">
        <section className="mx-auto grid grid-cols-1 max-w-6xl gap-12 px-4 pb-20 pt-10 sm:px-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:items-center lg:pt-16">
          <div>
            <h1 className="display text-5xl leading-[1.02] sm:text-6xl lg:text-7xl">Every kilogram of waste, on the record.</h1>
            <p className="mt-6 max-w-xl text-lg text-muted">Kenya&rsquo;s cities produce more waste than anyone can verify. EcoImpact gives each load a tag, a manifest, a weighbridge entry and an independent check, so collectors, recyclers, counties and producers can all point at the same number.</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/request-access" className={cn(buttonVariants({ variant: 'action', size: 'lg' }))}>Request access</Link>
              <Link href="/login" className={cn(buttonVariants({ variant: 'secondary', size: 'lg' }))}>Sign in</Link>
            </div>
            <form action="/verify" method="get" className="mt-10 max-w-md">
              <label htmlFor="code" className="text-sm font-medium">Have a tag, manifest or certificate? Check it.</label>
              <div className="mt-2 flex gap-2">
                <Input id="code" name="code" placeholder="Paste a code or link" autoComplete="off" />
                <Button type="submit" variant="primary">Check</Button>
              </div>
            </form>
          </div>

          <div className="mx-auto w-full max-w-md lg:max-w-none">
            <figure>
              <div className="ticket p-6 shadow-pop" style={{ ['--notch-y' as string]: '5.5rem' }}>
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm text-muted">Load tag</p>
                    <p className="display num break-all text-2xl sm:text-3xl">TK7M2Q8XP4</p>
                    <p className="mt-1 text-sm text-muted">Recyclable plastics and paper</p>
                  </div>
                  <Qr value="https://ecoimpact.example/verify/TK7M2Q8XP4" size={88} className="shrink-0 max-sm:!size-16" />
                </div>
                <div className="perforation my-5" />
                <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                  <div><dt className="text-muted">Picked up from</dt><dd className="font-medium">Nyali Estate, Block C</dd></div>
                  <div><dt className="text-muted">Collector</dt><dd className="font-medium">Route 4, Moi Avenue</dd></div>
                  <div><dt className="text-muted">Collected</dt><dd className="num font-medium">412 kg</dd></div>
                  <div><dt className="text-muted">Weighed at facility</dt><dd className="num font-medium">409 kg</dd></div>
                </dl>
                <div className="perforation my-5" />
                <ChainRibbon steps={[
                  { label: 'Collected', state: 'done' },
                  { label: 'Tagged', state: 'done' },
                  { label: 'Weighed', state: 'done', detail: '409 kg' },
                  { label: 'Processed', state: 'current' },
                  { label: 'Verified', state: 'todo' },
                ]} />
              </div>
              <figcaption className="mt-3 text-sm text-muted">An example record. The weights are made up, but the shape is the real one: a 3 kg difference between pickup and weighbridge is shown, not smoothed over.</figcaption>
            </figure>
          </div>
        </section>

        <section id="who" className="border-y border-line bg-surface">
          <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
            <h2 className="max-w-2xl text-4xl sm:text-5xl">One record, four different reasons to want it.</h2>
            <dl className="mt-12 divide-y divide-line">
              {BUYERS.map((b) => (
                <div key={b.who} className="grid grid-cols-1 gap-4 py-8 md:grid-cols-[14rem_minmax(0,1fr)_minmax(0,1fr)] md:gap-10">
                  <dt className="display text-2xl">{b.who}</dt>
                  <dd className="text-muted"><span className="mb-1 block text-sm font-semibold text-ink">The problem</span>{b.pain}</dd>
                  <dd className="text-muted"><span className="mb-1 block text-sm font-semibold text-ink">What you get</span>{b.gets}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-6 max-w-2xl text-muted">Your clients get a portal to request pickups, pay invoices and see their own impact. Residents can report illegal dumping with a location and earn points for drop-offs.</p>
          </div>
        </section>

        <section id="proof" className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
          <h2 className="max-w-2xl text-4xl sm:text-5xl">How a kilo is proven.</h2>
          <p className="mt-4 max-w-2xl text-muted">Five steps, always in this order. Each one is written by a different person, and each one adds to the last without changing it.</p>
          <ol className="mt-12 grid gap-px overflow-hidden rounded-md border border-line bg-line md:grid-cols-5">
            {STEPS.map((s, i) => (
              <li key={s.t} className="bg-surface p-5">
                <p className="display num text-4xl text-primary dark:text-ink">{i + 1}</p>
                <h3 className="mt-3 text-xl">{s.t}</h3>
                <p className="mt-2 text-sm text-muted">{s.d}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="border-t border-line bg-sunken">
          <div className="mx-auto grid grid-cols-1 max-w-6xl gap-10 px-4 py-20 sm:px-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
            <h2 className="text-4xl sm:text-5xl">Built for how Kenya works.</h2>
            <ul className="grid gap-6 sm:grid-cols-2">
              <li><h3 className="text-xl">Pay by M-Pesa</h3><p className="mt-1 text-sm text-muted">Clients pay invoices with an STK push. Payments match to the invoice automatically, and the same callback never counts twice.</p></li>
              <li><h3 className="text-xl">Works on a weak signal</h3><p className="mt-1 text-sm text-muted">Tags are generated on the phone, so a collector can label a load before the network comes back.</p></li>
              <li><h3 className="text-xl">Made for NEMA and the county</h3><p className="mt-1 text-sm text-muted">Licensing, manifests, inspections, enforcement and landfill tracking sit in the same system as the loads they govern.</p></li>
              <li><h3 className="text-xl">Payroll with Kenyan statutory deductions</h3><p className="mt-1 text-sm text-muted">PAYE, NSSF, SHIF and the housing levy are worked out per employee, approved by a second person, and posted to the books.</p></li>
            </ul>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-4 py-20 text-center sm:px-6">
          <h2 className="mx-auto max-w-2xl text-4xl sm:text-5xl">Start with the loads you already move.</h2>
          <p className="mx-auto mt-4 max-w-xl text-muted">We set up your organisation, add your team and import your client list from a spreadsheet.</p>
          <div className="mt-8 flex justify-center gap-3">
            <Link href="/request-access" className={cn(buttonVariants({ variant: 'action', size: 'lg' }))}>Request access</Link>
            <Link href="/login" className={cn(buttonVariants({ variant: 'secondary', size: 'lg' }))}>Sign in</Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-6 text-sm text-muted sm:px-6">
          <Wordmark className="scale-90" />
          <nav aria-label="Footer" className="flex gap-4"><Link href="/verify" className="hover:text-ink">Check a record</Link><Link href="/request-access" className="hover:text-ink">Request access</Link><Link href="/login" className="hover:text-ink">Sign in</Link></nav>
        </div>
      </footer>
    </div>
  );
}
