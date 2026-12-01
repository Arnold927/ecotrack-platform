import Link from 'next/link';
import { SearchCheck } from 'lucide-react';
import { requireCan } from '@/server/auth/session';
import { portfolio } from '@/server/env/consultancy';
import { verificationQueue } from '@/server/env/signoff';
import { PageHeader, Section, Panel, EmptyState } from '@/components/page';
import { ActionButton, FormDialog } from '@/components/quick-form';
import { StatusBadge } from '@/components/ui/badge';
import { openClientAction, redeemCodeAction } from '@/app/actions/environment';
import { fmtDate } from '@/lib/utils';

export const metadata = { title: 'Reports to verify' };

export default async function VerificationPage() {
  const u = await requireCan('signoff:verify');
  const [queue, clients] = await Promise.all([verificationQueue(u), portfolio(u)]);
  const waiting = queue.filter((q) => q.state === 'approved');
  const history = queue.filter((q) => q.state === 'verified' || q.state === 'returned');
  const notYet = queue.filter((q) => q.state === 'prepared');
  return (
    <>
      <PageHeader title="Reports to verify" description={`${u.orgName ?? 'Your organisation'}. Organisations that gave you read-only access, and the reports they have approved for you to check. You can read their records and sign or return a report. You cannot change anything.`}
        actions={u.role === 'verifier' && <FormDialog trigger="Enter a client’s code" title="Enter a sharing code" description="The client creates a code for verifiers under “Who can see our records”." action={redeemCodeAction} submit="Link client" fields={[{ name: 'code', label: 'Sharing code', span: 2 }]} />} />
      <Section title={`Waiting for you (${waiting.length})`}>
        {waiting.length ? <ul className="divide-y divide-line rounded-md border border-line bg-surface">{waiting.map((q) => (
          <li key={q.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
            <span><Link href={`/verification/${q.id}`} className="font-medium underline-offset-2 hover:underline">{q.title}</Link><br /><span className="text-muted">{q.org} · approved by {q.approvedBy ?? 'the organisation'}</span></span>
            <Link href={`/verification/${q.id}`} className="text-primary underline dark:text-ink">Review and sign</Link>
          </li>))}</ul> : <Panel className="text-sm text-muted">Nothing is waiting. You are told when an organisation approves a report.</Panel>}
      </Section>
      <Section title="Clients" description="Open one to read its meters, entries, evidence and records.">
        {!clients.length ? <EmptyState icon={SearchCheck} title="No clients yet" description="A client gives you a sharing code made for verifiers. Enter it above." /> : (
          <ul className="grid gap-4 lg:grid-cols-2">{clients.map((c) => (
            <li key={c.orgId}><Panel className="h-full">
              <h3 className="text-lg">{c.name}</h3>
              <p className="text-sm text-muted">{c.county ?? ''}{c.county ? ' · ' : ''}since {c.since ? fmtDate(c.since) : '–'} · last entry {c.lastEntry ? fmtDate(c.lastEntry) : 'none yet'} · {queue.filter((q) => q.orgId === c.orgId && q.state === 'approved').length} to verify</p>
              <div className="mt-3"><ActionButton action={openClientAction} values={{ orgId: c.orgId }} variant="primary" pending="Opening">Open records</ActionButton></div>
            </Panel></li>))}</ul>)}
      </Section>
      {history.length > 0 && <Section title="Done"><ul className="divide-y divide-line rounded-md border border-line bg-surface">{history.map((q) => (
        <li key={q.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"><span><Link href={`/verification/${q.id}`} className="font-medium hover:underline">{q.title}</Link><br /><span className="text-muted">{q.org}</span></span><StatusBadge status={q.state} /></li>))}</ul></Section>}
      {notYet.length > 0 && <Section title="Not approved yet" description="The organisation has not approved these, so there is nothing for you to do."><ul className="divide-y divide-line rounded-md border border-line bg-surface">{notYet.slice(0, 10).map((q) => <li key={q.id} className="px-4 py-3 text-sm"><span className="font-medium">{q.title}</span> <span className="text-muted">· {q.org}</span></li>)}</ul></Section>}
    </>
  );
}
