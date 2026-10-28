import { requireCan } from '@/server/auth/session';
import { listProducts, producerFor } from '@/server/epr/producers';
import { listDeclarations, ownedCredits } from '@/server/epr/declarations';
import { db, t } from '@/db';
import { getPolicy } from '@/server/epr/policy';
import { PageHeader } from '@/components/page';
import { quarterOf } from '@/domain/epr';
import { DeclareForm } from './form';
import { redirect } from 'next/navigation';

export const metadata = { title: 'Declare packaging' };

export default async function DeclarePage() {
  const u = await requireCan('epr:producer');
  const prod = await producerFor(u);
  if (!prod || prod.status !== 'active') redirect('/epr');
  const [products, credits, rates, decls, policy] = await Promise.all([listProducts(u), ownedCredits(u.orgId!), db.select().from(t.eprFeeRates).orderBy(t.eprFeeRates.material), listDeclarations(u), getPolicy()]);
  const now = new Date();
  const cur = quarterOf(now), prev = quarterOf(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 3, 1)));
  const taken = new Set(decls.filter((d) => ['submitted', 'approved'].includes(d.d.status)).map((d) => d.d.period));
  const periods = [cur, prev].filter((p) => !taken.has(p));
  const byMat = new Map<string, number>(); for (const p of products) byMat.set(p.material, (byMat.get(p.material) ?? 0) + p.annualVolumeKg / 1000 / 4);
  return (
    <>
      <PageHeader back={{ href: '/epr', label: 'Producer duties' }} title="Declare packaging" description={policy.creditsOffset ? 'Confirm what you placed on the market, choose credits to count toward what you owe, and send it to NEMA.' : 'Confirm what you placed on the market and send it to NEMA.'} />
      <DeclareForm policy={policy} periods={periods} rates={rates.map((r) => ({ material: r.material, ratePerTonneKes: r.ratePerTonneKes, targetRecoveryPct: r.targetRecoveryPct }))}
        initial={[...byMat.entries()].map(([material, tonnes]) => ({ material, tonnes: Math.round(tonnes * 1000) / 1000 }))}
        credits={credits.map((c) => ({ id: c.c.id, serial: c.c.serial, tonnes: c.c.tonnes, stream: c.stream, material: c.c.material }))} />
    </>
  );
}
