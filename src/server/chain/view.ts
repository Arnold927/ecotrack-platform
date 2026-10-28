import type { ChainStep } from '@/components/chain-ribbon';
import { fmtDateTime, kgText } from '@/lib/utils';

type M = { status: string; code: string; declaredKg: number; receivedKg: number | null; dispatchedAt: Date | null; deliveredAt: Date | null; verifiedAt: Date | null; carrierSignature: unknown; disposerSignature: unknown };
type B = { status: string; outputKg: number; receivedKg: number; processedAt: Date | null; verifiedAt: Date | null };

/** The five-step chain for a manifest: what has happened and where the load is now. */
export function manifestRibbon(m: M, pickups: { count: number; kg: number }, batches: B[], landfill = false): ChainStep[] {
  const processed = batches.length > 0, allVerified = processed && batches.every((b) => b.status === 'verified');
  const delivered = ['delivered', 'verified'].includes(m.status);
  const problem = m.status === 'disputed';
  const steps: ChainStep[] = [
    { label: 'Collected', state: 'done', detail: `${pickups.count} ${pickups.count === 1 ? 'pickup' : 'pickups'}, ${kgText(pickups.kg)}` },
    { label: 'Manifest signed', state: m.dispatchedAt ? 'done' : 'current', detail: m.code, time: fmtDateTime(m.dispatchedAt) },
    { label: 'Weighed in', state: problem ? 'problem' : delivered ? 'done' : 'current', detail: m.receivedKg != null ? kgText(m.receivedKg) : `${kgText(m.declaredKg)} declared`, time: m.deliveredAt ? fmtDateTime(m.deliveredAt) : undefined },
  ];
  if (landfill) {
    steps.push({ label: 'Disposed', state: m.status === 'verified' ? 'done' : delivered ? 'current' : 'todo', detail: 'Landfill' });
  } else {
    steps.push({ label: 'Processed', state: processed ? 'done' : delivered ? 'current' : 'todo', detail: processed ? `${kgText(batches.reduce((a, b) => a + b.outputKg, 0))} recovered` : undefined, time: processed ? fmtDateTime(batches[0].processedAt) : undefined });
  }
  steps.push({ label: 'Verified', state: m.status === 'verified' ? 'done' : (landfill ? delivered : processed && !allVerified) || allVerified ? 'current' : 'todo', time: m.verifiedAt ? fmtDateTime(m.verifiedAt) : undefined });
  return steps;
}

export function collectionRibbon(c: { status: string; collectedAt: Date }, manifest: M | null, batches: B[]): ChainStep[] {
  if (!manifest) return [
    { label: 'Collected', state: 'done', time: fmtDateTime(c.collectedAt) }, { label: 'Manifest signed', state: 'current' },
    { label: 'Weighed in', state: 'todo' }, { label: 'Processed', state: 'todo' }, { label: 'Verified', state: 'todo' },
  ];
  const steps = manifestRibbon(manifest, { count: 1, kg: 0 }, batches);
  steps[0] = { label: 'Collected', state: 'done', time: fmtDateTime(c.collectedAt) };
  return steps;
}
