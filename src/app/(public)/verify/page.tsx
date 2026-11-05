import { redirect } from 'next/navigation';
import { Panel } from '@/components/page';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form';

export const metadata = { title: 'Check a record' };

/** Anyone can paste a tag code or a check link. We only use its last path segment. */
export default async function VerifyLookup({ searchParams }: { searchParams: Promise<{ code?: string }> }) {
  const { code } = await searchParams;
  if (code) {
    const token = code.trim().split(/[/?#]/).filter(Boolean).pop() ?? '';
    if (/^[A-Za-z0-9_-]{8,64}$/.test(token)) redirect(`/verify/${token}`);
  }
  return (
    <div className="mx-auto max-w-xl pt-6">
      <h1 className="text-4xl">Check a record</h1>
      <p className="mt-2 text-muted">Paste the code printed on a waste tag, manifest, certificate, invoice or report, or the link from its QR code. You will see what EcoImpact has on record, with no sign-in.</p>
      <Panel className="mt-8">
        <form action="/verify" method="get" className="grid gap-3">
          <label htmlFor="code" className="text-sm font-medium">Code or link</label>
          <Input id="code" name="code" placeholder="TK7M2Q8XP4 or https://…/verify/…" autoComplete="off" defaultValue={code} aria-invalid={code ? true : undefined} />
          {code && <p role="alert" className="text-sm text-danger">That does not look like a valid code. Check it and try again.</p>}
          <div><Button type="submit" variant="primary">Check</Button></div>
        </form>
      </Panel>
    </div>
  );
}
