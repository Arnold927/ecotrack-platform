import { CircleCheck, CircleDashed, CircleX } from 'lucide-react';
import { ASSURANCE_LABEL, type Assurance } from '@/domain/assurance';
import { Panel } from '@/components/page';
import { fmtDateTime } from '@/lib/utils';

type Ev = { id: string; stage: string; decision: string; signerName: string; signerOrg: string | null; note: string | null; createdAt: Date };

/** The three steps of a report's review: prepared, approved by the organisation, verified by an outside verifier. */
export function AssurancePanel({ state, events, preparedBy, preparedAt, children, showNotes = true }: { state: Assurance; events: Ev[]; preparedBy: string; preparedAt: Date; children?: React.ReactNode; showNotes?: boolean }) {
  const approved = events.find((e) => e.stage === 'approved' && e.decision === 'signed');
  const verdict = events.find((e) => e.stage === 'verified');
  const step = (done: boolean, failed: boolean, title: string, line: string, note?: string | null) => (
    <li className="flex gap-3">
      {failed ? <CircleX className="mt-0.5 size-5 shrink-0 text-danger" /> : done ? <CircleCheck className="mt-0.5 size-5 shrink-0 text-ok" /> : <CircleDashed className="mt-0.5 size-5 shrink-0 text-faint" />}
      <div><p className="font-medium">{title}</p><p className="text-sm text-muted">{line}</p>{showNotes && note && <p className="mt-0.5 text-sm">“{note}”</p>}</div>
    </li>
  );
  return (
    <Panel>
      <h2 className="text-lg">Review</h2>
      <p className="mt-0.5 text-sm text-muted">{ASSURANCE_LABEL[state]}.</p>
      <ol className="mt-4 grid gap-4">
        {step(true, false, 'Prepared', `By ${preparedBy} on ${fmtDateTime(preparedAt)}.`)}
        {step(!!approved, false, 'Approved by the organisation', approved ? `${approved.signerName}${approved.signerOrg ? `, ${approved.signerOrg}` : ''}, ${fmtDateTime(approved.createdAt)}.` : 'Waiting for someone with authority in the organisation to approve it.', approved?.note)}
        {step(verdict?.decision === 'signed', verdict?.decision === 'rejected', verdict?.decision === 'rejected' ? 'Returned by the verifier' : 'Verified independently', verdict ? `${verdict.signerName}${verdict.signerOrg ? `, ${verdict.signerOrg}` : ''}, ${fmtDateTime(verdict.createdAt)}.` : approved ? 'Waiting for an independent verifier.' : 'Comes after approval.', verdict?.note)}
      </ol>
      {children && <div className="mt-4 flex flex-wrap gap-2">{children}</div>}
    </Panel>
  );
}
