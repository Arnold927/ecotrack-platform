/**
 * The review of a saved report: prepared, approved by the organisation, then verified by an independent verifier.
 * Pure, so the same rule drives the report page, the verifier's queue and the public check page.
 */
export type Assurance = 'prepared' | 'approved' | 'verified' | 'returned';
export type SignoffEvent = { stage: string; decision: string };

/** Where a report stands, from its sign-offs in the order they happened. */
export function assuranceOf(events: SignoffEvent[]): Assurance {
  let s: Assurance = 'prepared';
  for (const e of events) {
    if (e.stage === 'approved' && e.decision === 'signed' && s === 'prepared') s = 'approved';
    else if (e.stage === 'verified' && s === 'approved') s = e.decision === 'signed' ? 'verified' : 'returned';
  }
  return s;
}

export const ASSURANCE_LABEL: Record<Assurance, string> = {
  prepared: 'Prepared', approved: 'Approved by the organisation', verified: 'Verified by an independent verifier', returned: 'Returned by the verifier',
};
