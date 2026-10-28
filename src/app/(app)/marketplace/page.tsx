import { requireCan } from '@/server/auth/session';
import { can } from '@/server/rbac';
import { marketplaceOverview, MATERIALS } from '@/server/business/marketplace';
import { PageHeader, Ledger, Section, Panel, EmptyState } from '@/components/page';
import { FilteredList } from '@/components/filtered-list';
import { StatusBadge } from '@/components/ui/badge';
import { ActionButton, FormDialog } from '@/components/quick-form';
import { createListingAction, payOrderAction, placeOrderAction, setListingStatusAction, setOrderStatusAction } from '@/app/actions/work';
import { fmtDate, fmtDec, fmtKes } from '@/lib/utils';
import { Store } from 'lucide-react';

export const metadata = { title: 'Marketplace' };

export default async function MarketplacePage() {
  const u = await requireCan('marketplace:browse');
  const d = await marketplaceOverview(u);
  const sell = can(u.role, 'marketplace:sell');
  const open = d.sales.filter((s) => !['fulfilled', 'cancelled'].includes(s.o.status));
  return (
    <>
      <PageHeader title="Marketplace" description="Recovered materials for sale by recyclers and community groups. Prices are per tonne. An invoice is raised when you order."
        actions={sell && <FormDialog trigger="List material" title="List material for sale" action={createListingAction} submit="Publish listing" fields={[{ name: 'title', label: 'Title', span: 2 }, { name: 'category', label: 'Material', type: 'select', required: true, value: 'PET plastic', options: MATERIALS.map((m) => ({ value: m, label: m })) }, { name: 'grade', label: 'Grade or form', placeholder: 'Baled, washed, clear' }, { name: 'pricePerTonneKes', label: 'Price per tonne (KES)', type: 'number' }, { name: 'quantityTonnes', label: 'Tonnes available', type: 'number' }, { name: 'location', label: 'Where it can be collected' }, { name: 'description', label: 'Details', type: 'textarea', rows: 3 }]} />} />
      <Ledger items={[{ label: 'For sale now', value: String(d.listings.length) }, ...(sell ? [{ label: 'Your listings', value: String(d.mine.filter((l) => l.status === 'active').length) }, { label: 'Orders to handle', value: String(open.length), tone: open.length ? 'primary' as const : undefined }] : [{ label: 'Your orders', value: String(d.purchases.length) }])]} />
      <Section title="Available to buy">
        <FilteredList noun="listing" placeholder="Search material, seller or place"
          facets={[{ key: 'category', label: 'Material' }, { key: 'seller', label: 'Seller' }]}
          sorts={[{ key: 'price_asc', label: 'Price, lowest first', dir: 'asc' }, { key: 'price_desc', label: 'Price, highest first', dir: 'desc' }, { key: 'qty', label: 'Most available', dir: 'desc' }]}
          empty={<EmptyState icon={Store} title="Nothing for sale right now" description="When a recycler or community group lists material, it will appear here." />}
          items={d.listings.map((l) => ({ key: l.id, text: `${l.title} ${l.seller} ${l.location ?? ''} ${l.category} ${l.grade ?? ''} ${l.description ?? ''}`, facets: { category: l.category, seller: l.seller },
            sort: { price_asc: l.pricePerTonneKes, price_desc: l.pricePerTonneKes, qty: l.quantityTonnes }, node: (
          <Panel key={l.id}><div className="flex items-start justify-between gap-2"><div><h3 className="text-base">{l.title}</h3><p className="text-sm text-muted">{l.seller}{l.location ? ` · ${l.location}` : ''}</p></div><StatusBadge status={l.status === 'withdrawn' ? 'cancelled' : l.status} /></div>
            <p className="mt-3 text-2xl font-bold">{fmtKes(l.pricePerTonneKes)}<span className="text-sm font-normal text-muted"> per tonne</span></p>
            <p className="text-sm text-muted">{fmtDec(l.quantityTonnes, 1)} t available · {l.category}{l.grade ? `, ${l.grade}` : ''}</p>
            {l.description && <p className="mt-2 text-sm">{l.description}</p>}
            {l.status === 'active' && u.orgId && l.sellerOrgId !== u.orgId && <div className="mt-3"><FormDialog trigger="Order" title={`Order ${l.title}`} description={`${fmtKes(l.pricePerTonneKes)} per tonne, VAT added on the invoice.`} action={placeOrderAction} hidden={{ listingId: l.id }} submit="Place order" fields={[{ name: 'quantityTonnes', label: `Tonnes (up to ${fmtDec(l.quantityTonnes, 1)})`, type: 'number' }, { name: 'delivery', label: 'How you get it', type: 'select', required: true, value: 'self_collect', options: [{ value: 'self_collect', label: 'I will collect' }, { value: 'delivery', label: 'Deliver to me' }] }, { name: 'address', label: 'Delivery address' }, { name: 'contactName', label: 'Contact name', value: u.name }, { name: 'contactPhone', label: 'Contact phone', type: 'tel' }, { name: 'contactEmail', label: 'Contact email', type: 'email', value: u.email }]} /></div>}
          </Panel>) }))} />
      </Section>
      {sell && <>
        <Section title="Orders you received"><FilteredList noun="order" className="grid gap-2" placeholder="Search order, material or buyer" facets={[{ key: 'status', label: 'Status' }]}
          sorts={[{ key: 'newest', label: 'Newest first', dir: 'desc' }, { key: 'total', label: 'Largest first', dir: 'desc' }]}
          empty={<p className="text-sm text-muted">No orders yet.</p>}
          items={d.sales.map(({ o, title, inv, invNo, buyer }) => ({ key: o.id, text: `${o.code} ${title} ${o.contactName} ${o.contactPhone} ${invNo ?? ''}`, facets: { status: o.status }, sort: { newest: o.code, total: o.total }, node: (
          <Panel key={o.id}><div className="flex flex-wrap items-start justify-between gap-2"><div><p className="font-medium">{o.code} · {title}</p><p className="text-sm text-muted">{fmtDec(o.quantityTonnes, 1)} t · {fmtKes(o.total)} · {o.contactName}, {o.contactPhone} · {o.delivery === 'delivery' ? `deliver to ${o.address}` : 'buyer collects'} · {fmtDate(o.createdAt)}</p><p className="text-sm text-muted">Invoice {invNo ?? '–'}: {inv === 'paid' ? 'paid' : inv === 'void' ? 'void' : 'not paid yet'}</p></div>
            <div className="flex flex-wrap items-center gap-2"><StatusBadge status={o.status} />
              {!['fulfilled', 'cancelled'].includes(o.status) && <>
                {inv && inv !== 'paid' && inv !== 'void' && <FormDialog trigger="Record payment" icon={false} size="sm" title={`Payment for ${o.code}`} action={payOrderAction} hidden={{ id: o.id }} submit="Record payment" fields={[{ name: 'method', label: 'Received by', type: 'select', required: true, value: 'mpesa', options: [{ value: 'mpesa', label: 'M-Pesa' }, { value: 'bank', label: 'Bank transfer' }, { value: 'cash', label: 'Cash' }] }, { name: 'reference', label: 'Reference' }]} />}
                {o.status === 'pending_payment' && <ActionButton action={setOrderStatusAction} values={{ id: o.id, status: 'confirmed' }}>Confirm</ActionButton>}
                <ActionButton action={setOrderStatusAction} values={{ id: o.id, status: 'fulfilled' }} variant="primary">Mark handed over</ActionButton>
                <ActionButton action={setOrderStatusAction} values={{ id: o.id, status: 'cancelled' }}>Cancel</ActionButton></>}</div></div>{buyer ? null : null}</Panel>) }))} /></Section>
        <Section title="Your listings"><FilteredList noun="listing" className="grid gap-2" placeholder="Search your listings" facets={[{ key: 'status', label: 'Status' }]}
          empty={<p className="text-sm text-muted">You have not listed anything yet.</p>}
          items={d.mine.map((l) => ({ key: l.id, text: `${l.title} ${l.category}`, facets: { status: l.status }, node: (
          <Panel key={l.id}><div className="flex flex-wrap items-center justify-between gap-2"><div><p className="font-medium">{l.title}</p><p className="text-sm text-muted">{fmtKes(l.pricePerTonneKes)} per tonne · {fmtDec(l.quantityTonnes, 1)} t left · {l.category}</p></div>
            <div className="flex items-center gap-2"><StatusBadge status={l.status === 'withdrawn' ? 'cancelled' : l.status} />{l.status === 'active' && <ActionButton action={setListingStatusAction} values={{ id: l.id, status: 'withdrawn' }}>Withdraw</ActionButton>}{l.status === 'withdrawn' && <ActionButton action={setListingStatusAction} values={{ id: l.id, status: 'active' }}>Relist</ActionButton>}</div></div></Panel>) }))} /></Section></>}
      {d.purchases.length > 0 && <Section title="Your orders"><FilteredList noun="order" className="grid gap-2" placeholder="Search your orders" facets={[{ key: 'status', label: 'Status' }]}
        items={d.purchases.map(({ o, title, seller, invNo, inv }) => ({ key: o.id, text: `${o.code} ${title} ${seller} ${invNo ?? ''}`, facets: { status: o.status }, node: (
        <Panel key={o.id}><div className="flex flex-wrap items-center justify-between gap-2"><div><p className="font-medium">{o.code} · {title}</p><p className="text-sm text-muted">From {seller} · {fmtDec(o.quantityTonnes, 1)} t · {fmtKes(o.total)} · invoice {invNo ?? '–'} {inv === 'paid' ? 'paid' : 'unpaid'}</p></div><StatusBadge status={o.status} /></div></Panel>) }))} /></Section>}
    </>
  );
}
