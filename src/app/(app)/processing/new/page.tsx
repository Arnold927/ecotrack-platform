import { requireCan } from '@/server/auth/session';
import { listProcessable } from '@/server/queries/chain';
import { db, t } from '@/db';
import { PageHeader, EmptyState } from '@/components/page';
import { NewBatchForm } from './new-batch-form';
import { Button } from '@/components/ui/button';
import Link from 'next/link';

export const metadata = { title: 'Record processing' };

export default async function NewBatchPage({ searchParams }: { searchParams: Promise<{ manifest?: string }> }) {
  const u = await requireCan('processing:write');
  const sp = await searchParams;
  const [loads, factors] = await Promise.all([listProcessable(u), db.select({ key: t.emissionFactors.key, label: t.emissionFactors.label }).from(t.emissionFactors).orderBy(t.emissionFactors.label)]);
  return (
    <>
      <PageHeader back={{ href: '/processing', label: 'Processing' }} title="Record processing" description="Say what came in, what came out and what was left over. Diversion, emissions avoided and the grade are worked out from these weights." />
      {loads.length === 0 ? <EmptyState title="No loads waiting to be processed" description="Weigh a delivered load in first. It will appear here once it is received." action={<Button asChild variant="primary"><Link href="/receiving">Go to receiving</Link></Button>} />
        : <NewBatchForm loads={loads.map((l) => ({ id: l.id, code: l.code, stream: l.stream, remainingKg: Math.round(l.remainingKg * 1000) / 1000, facility: l.facility }))} factors={factors} initial={sp.manifest} />}
    </>
  );
}
