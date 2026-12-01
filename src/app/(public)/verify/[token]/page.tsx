import { notFound } from 'next/navigation';
import Link from 'next/link';
import { ShieldCheck, ShieldAlert, Clock } from 'lucide-react';
import { resolveToken } from '@/server/verify';
import { ChainRibbon } from '@/components/chain-ribbon';
import { KeyValue, Panel } from '@/components/page';
import { StatusBadge, StreamTag } from '@/components/ui/badge';
import { fmtDate, fmtDateTime, fmtDec, kgText } from '@/lib/utils';

export const metadata = { title: 'Verify a record', robots: { index: false } };
export const dynamic = 'force-dynamic';

function Banner({ tone, title, text }: { tone: 'ok' | 'warn' | 'danger'; title: string; text: string }) {
  const cls = { ok: 'border-ok/40 bg-ok-soft text-ok', warn: 'border-warn/40 bg-warn-soft text-warn', danger: 'border-danger/40 bg-danger-soft text-danger' }[tone];
  const Icon = tone === 'ok' ? ShieldCheck : tone === 'warn' ? Clock : ShieldAlert;
  return <div role="status" className={`flex items-start gap-3 rounded-md border px-4 py-3 ${cls}`}><Icon className="mt-0.5 size-5 shrink-0" /><div><p className="font-semibold">{title}</p><p className="text-sm text-ink/80 dark:text-ink/70">{text}</p></div></div>;
}

export default async function VerifyPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const r = await resolveToken(token);
  if (!r) notFound();

  if (r.kind === 'manifest') {
    const d = r.data!;
    const intact = d.integrity.content && d.integrity.carrier !== false && d.integrity.disposer !== false;
    return (
      <>
        <h1 className="mb-1 text-3xl min-[360px]:text-4xl">Manifest <span className="whitespace-nowrap">{d.code}</span></h1>
        <p className="mb-6 text-muted">A signed record of one load of waste, checked just now against its fingerprints.</p>
        {!intact ? <Banner tone="danger" title="This record has been altered" text="Its contents no longer match what was signed. Do not rely on it." />
          : d.status === 'verified' ? <Banner tone="ok" title="Verified end to end" text="The load was signed by the carrier, weighed in at the destination and independently verified." />
            : d.status === 'disputed' ? <Banner tone="danger" title="Disputed" text="A party has raised a problem with this load. It is under review." />
              : <Banner tone="warn" title="In progress" text="Signatures are genuine so far. Later steps have not happened yet." />}
        <Panel className="mt-6"><ChainRibbon steps={d.ribbon} /></Panel>
        <Panel className="mt-6">
          <KeyValue cols={3} items={[
            { label: 'Status', value: <StatusBadge status={d.status} /> }, { label: 'Waste stream', value: <StreamTag stream={d.stream as never} /> }, { label: 'Pickups', value: d.pickups },
            { label: 'Declared', value: kgText(d.declaredKg) }, { label: 'Weighed in', value: d.receivedKg != null ? kgText(d.receivedKg) : 'Not yet' }, { label: 'Carrier', value: d.carrier },
            { label: 'Destination', value: d.facility }, { label: 'Dispatched', value: fmtDateTime(d.dispatchedAt) }, { label: 'Delivered', value: fmtDateTime(d.deliveredAt) },
          ]} />
          <div className="perforation my-5" />
          <ul className="grid gap-4 text-sm sm:grid-cols-2">
            {[['Carrier signature', d.carrierSigner, d.integrity.carrier, d.carrierHash], ['Receiving facility signature', d.disposerSigner, d.integrity.disposer, d.disposerHash]].map(([label, who, ok, hash]) => (
              <li key={String(label)}><p className="text-muted">{label}</p>{who ? (<><p className="font-semibold">{String(who)} {ok === false ? '· does not match' : '· matches'}</p><p className="num break-all text-xs text-faint">{String(hash)}</p></>) : <p className="text-faint">Waiting</p>}</li>
            ))}
          </ul>
          {d.batches.length > 0 && <><div className="perforation my-5" /><p className="mb-2 text-sm text-muted">Processing</p><ul className="grid gap-1 text-sm">{d.batches.map((b) => <li key={b.code}><Link className="text-primary underline dark:text-ink" href={`/verify/${b.verifyToken}`}>{b.code}</Link> · {kgText(b.outputKg)} recovered · <StatusBadge status={b.status} /></li>)}</ul></>}
        </Panel>
      </>
    );
  }

  if (r.kind === 'batch') {
    const d = r.data!;
    return (
      <>
        <h1 className="mb-1 text-3xl min-[360px]:text-4xl">Processing batch <span className="whitespace-nowrap">{d.code}</span></h1>
        <p className="mb-6 text-muted">What happened to a load of {d.stream} waste after it arrived.</p>
        {d.status === 'verified' ? <Banner tone="ok" title="Independently verified" text={`Checked by ${d.verifiedByOrg ?? 'a third party'} on ${fmtDateTime(d.verifiedAt)}.`} />
          : d.status === 'rejected' ? <Banner tone="danger" title="Rejected" text="The reviewer did not accept this batch." /> : <Banner tone="warn" title="Awaiting verification" text="Processed and recorded, but not yet checked by an independent party." />}
        <Panel className="mt-6">
          <KeyValue cols={3} items={[
            { label: 'Material', value: d.material }, { label: 'Method', value: d.method }, { label: 'Facility', value: `${d.facility} (${d.processor})` },
            { label: 'Received', value: kgText(d.receivedKg) }, { label: 'Recovered', value: kgText(d.outputKg) }, { label: 'Residue to disposal', value: kgText(d.residueKg) },
            { label: 'Diverted from disposal', value: `${fmtDec(d.diversionRate * 100, 0)}%` }, { label: 'Emissions avoided', value: `${fmtDec(d.co2eAvoidedKg, 0)} kg CO₂e` }, { label: 'Grade', value: d.ecoGrade },
            { label: 'Recovery credit', value: d.credit ? `${d.credit.serial} · ${d.credit.tonnes} t` : 'Not issued' },
          ]} />
        </Panel>
      </>
    );
  }

  if (r.kind === 'licence') {
    const d = r.data!;
    return (
      <>
        <h1 className="mb-1 text-3xl min-[360px]:text-4xl">Licence <span className="whitespace-nowrap">{d.number}</span></h1>
        <p className="mb-6 text-muted">{d.type} issued by NEMA Kenya.</p>
        {d.status === 'active' ? <Banner tone="ok" title="This licence is valid" text={`${d.holder} is licensed until ${new Date(d.expiresAt).toLocaleDateString('en-KE', { day: 'numeric', month: 'long', year: 'numeric' })}.`} />
          : <Banner tone="danger" title={`This licence is ${d.status}`} text="Do not treat the holder as licensed for this activity." />}
        <Panel className="mt-6"><KeyValue cols={3} items={[{ label: 'Holder', value: d.holder }, { label: 'Licence', value: d.type }, { label: 'Status', value: <StatusBadge status={d.status} /> }, { label: 'Issued', value: fmtDateTime(d.issuedAt).split(',')[0] }, { label: 'Expires', value: fmtDateTime(d.expiresAt).split(',')[0] }]} /></Panel>
      </>
    );
  }

  if (r.kind === 'report') {
    const d = r.data!;
    return (
      <>
        <h1 className="mb-1 text-3xl min-[360px]:text-4xl">{d.title}</h1>
        <p className="mb-6 text-muted">Report prepared by {d.org} on {fmtDateTime(d.createdAt)}.</p>
        {d.intact ? <Banner tone="ok" title="Figures match the issued report" text="The figures below are exactly what was generated. Compare them with the copy you were given." />
          : <Banner tone="danger" title="This record does not match its fingerprint" text="Its contents were changed after it was issued." />}
        <Panel className="mt-6"><KeyValue cols={3} items={Object.entries(d.summary).map(([k, v]) => ({ label: k, value: typeof v === 'number' ? fmtDec(v, Number.isInteger(v) ? 0 : 1) : String(v) }))} />
          <div className="perforation my-5" /><p className="num break-all text-xs text-muted">Fingerprint {d.hash}</p></Panel>
        {d.assurance.state !== 'prepared' && (
          <Panel className="mt-6 text-sm">
            <h2 className="text-lg">Review</h2>
            <ul className="mt-2 grid gap-1.5">
              {d.assurance.approved && <li>Approved by {d.assurance.approved.by}{d.assurance.approved.org ? `, ${d.assurance.approved.org}` : ''}, {fmtDateTime(d.assurance.approved.at)}.</li>}
              {d.assurance.verified && <li className="font-medium text-ok">Verified independently by {d.assurance.verified.by}{d.assurance.verified.org ? `, ${d.assurance.verified.org}` : ''}, {fmtDateTime(d.assurance.verified.at)}.</li>}
              {d.assurance.returned && <li className="font-medium text-danger">Returned by the verifier{d.assurance.returned.org ? `, ${d.assurance.returned.org}` : ''}, {fmtDateTime(d.assurance.returned.at)}. Do not rely on these figures; ask the organisation for a corrected report.</li>}
            </ul>
          </Panel>)}
      </>
    );
  }

  if (r.kind === 'invoice') {
    const d = r.data!;
    return (
      <>
        <h1 className="mb-1 text-3xl min-[360px]:text-4xl">Invoice <span className="whitespace-nowrap">{d.number}</span></h1>
        <p className="mb-6 text-muted">Issued by {d.issuer} to {d.billTo}.</p>
        {d.status === 'paid' ? <Banner tone="ok" title="Genuine and paid" text="This invoice was issued through EcoImpact and has been paid in full." />
          : d.status === 'void' ? <Banner tone="danger" title="Voided" text="The issuer cancelled this invoice. Do not pay it." />
            : <Banner tone={d.status === 'overdue' ? 'warn' : 'ok'} title={d.status === 'overdue' ? 'Genuine, and overdue' : 'Genuine, awaiting payment'} text="This invoice was issued through EcoImpact." />}
        <Panel className="mt-6"><KeyValue cols={3} items={[{ label: 'Issued', value: fmtDate(d.issueDate) }, { label: 'Due', value: fmtDate(d.dueDate) }, { label: 'Status', value: <StatusBadge status={d.status} /> }, { label: 'Total', value: `KES ${fmtDec(d.total, 2)}` }, { label: 'Paid so far', value: `KES ${fmtDec(d.paid, 2)}` }]} /></Panel>
      </>
    );
  }

  const d = r.data!;
  return (
    <>
      <h1 className="mb-1 text-3xl min-[360px]:text-4xl">Waste tag <span className="whitespace-nowrap">{d.code}</span></h1>
      <p className="mb-6 text-muted">{kgText(d.weightKg)} of {d.stream} waste collected by {d.operator} on {fmtDateTime(d.collectedAt)}.</p>
      <Panel><ChainRibbon steps={d.ribbon} /></Panel>
      {d.manifestToken && <p className="mt-4 text-sm">It travelled on <Link className="text-primary underline dark:text-ink" href={`/verify/${d.manifestToken}`}>manifest {d.manifestCode}</Link>.</p>}
    </>
  );
}
