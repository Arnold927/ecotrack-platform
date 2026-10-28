import Link from 'next/link';
import { Coins } from 'lucide-react';
import { requireCan } from '@/server/auth/session';
import { creditMarket } from '@/server/epr/market';
import { PageHeader, Ledger, Section, Panel, EmptyState } from '@/components/page';
import { DataTable } from '@/components/data-table';
import { StatusBadge } from '@/components/ui/badge';
import { FormDialog, ActionButton } from '@/components/quick-form';
import { buyCreditAction, listCreditAction, unlistCreditAction } from '@/app/actions/epr';
import { fmtDec, fmtKes } from '@/lib/utils';

export const metadata = { title: 'Recovery credits' };

export default async function CreditsPage() {
  const u = await requireCan('credits:trade');
  const { mine, market } = await creditMarket(u);
  const own = mine.filter((m) => m.c.ownerOrgId === u.orgId || u.role === 'platform_admin');
  const sells = u.orgType === 'recycler' || u.role === 'platform_admin' || u.orgType === 'producer';
  const held = own.filter((m) => ['issued', 'listed'].includes(m.c.status));
  return (
    <>
      <PageHeader title="Recovery credits" description="One credit is one batch of material that was recovered and independently verified. Recyclers earn them. Producers use them to meet recovery targets." />
      <Ledger items={[
        { label: 'Credits you hold', value: fmtDec(held.reduce((a, m) => a + m.c.tonnes, 0), 1), unit: 't' },
        { label: 'For sale by you', value: fmtDec(own.filter((m) => m.c.status === 'listed').reduce((a, m) => a + m.c.tonnes, 0), 1), unit: 't' },
        { label: 'Redeemed', value: fmtDec(own.filter((m) => m.c.status === 'redeemed').reduce((a, m) => a + m.c.tonnes, 0), 1), unit: 't', tone: 'ok' },
        { label: 'Available to buy', value: fmtDec(market.reduce((a, m) => a + m.c.tonnes, 0), 1), unit: 't' },
      ]} />
      <Section title="Your credits">
        {own.length ? (
          <Panel padded={false}><ul className="divide-y divide-line">{own.map((m) => (
            <li key={m.c.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
              <div><p className="font-semibold tracking-wide">{m.c.serial}</p><p className="text-muted">{m.c.material} · grade {m.grade} · batch <Link className="underline" href={`/verify/${m.verifyToken}`}>{m.batchCode}</Link></p></div>
              <div className="flex items-center gap-3"><span className="num font-semibold">{fmtDec(m.c.tonnes, 2)} t</span>{m.c.priceKes != null && <span className="text-muted">{fmtKes(m.c.priceKes)} / t</span>}<StatusBadge status={m.c.status} />
                {sells && m.c.status === 'issued' && <FormDialog trigger="Sell" icon={false} size="sm" title={`Sell ${m.c.serial}`} description={`${m.c.tonnes} t of ${m.c.material}.`} action={listCreditAction} hidden={{ creditId: m.c.id }} submit="List for sale" fields={[{ name: 'pricePerTonneKes', label: 'Price per tonne (KES)', type: 'number', span: 2 }]} />}
                {m.c.status === 'listed' && <ActionButton action={unlistCreditAction} values={{ creditId: m.c.id }}>Take off market</ActionButton>}</div>
            </li>))}</ul></Panel>
        ) : <EmptyState icon={Coins} title="No credits yet" description="Credits are issued automatically when an independent reviewer verifies a processing batch." />}
      </Section>
      <Section title="On the market" description="Listed by other organisations. Buying transfers the credit and issues you an invoice from the seller.">
        <DataTable searchPlaceholder="Search material or seller" empty="Nothing is listed for sale right now." columns={[{ key: 'serial', header: 'Credit', format: 'code' }, { key: 'material', header: 'Material', sub: 'owner' }, { key: 'tonnes', header: 'Tonnes', format: 'dec', align: 'right' }, { key: 'price', header: 'Per tonne', format: 'kes', align: 'right' }, { key: 'total', header: 'Total', format: 'kes', align: 'right' }, { key: 'grade', header: 'Grade', hideBelow: 'md' }]}
          rows={market.map((m) => ({ id: m.c.id, serial: m.c.serial, material: m.c.material, owner: m.owner, tonnes: m.c.tonnes, price: m.c.priceKes, total: Math.round(m.c.tonnes * (m.c.priceKes ?? 0)), grade: m.grade }))} />
        {market.length > 0 && <div className="mt-3 flex flex-wrap gap-2">{market.map((m) => <ActionButton key={m.c.id} action={buyCreditAction} values={{ creditId: m.c.id }} variant="primary" pending="Buying">Buy {m.c.serial}</ActionButton>)}</div>}
      </Section>
    </>
  );
}
