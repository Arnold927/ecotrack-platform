import { Handshake } from 'lucide-react';
import { requireCan } from '@/server/auth/session';
import { partnersOverview } from '@/server/epr/partners';
import { PageHeader, Ledger, Section, Panel, EmptyState } from '@/components/page';
import { FilteredList } from '@/components/filtered-list';
import { StatusBadge } from '@/components/ui/badge';
import { FormDialog, ActionButton } from '@/components/quick-form';
import { applyOpportunityAction, closeOpportunityAction, decidePartnerAction, postOpportunityAction } from '@/app/actions/epr';
import { fmtDate, fmtInt } from '@/lib/utils';

export const metadata = { title: 'Partnerships' };
const KINDS = [{ value: 'collection', label: 'Collection' }, { value: 'sorting', label: 'Sorting and aggregation' }, { value: 'awareness', label: 'Community awareness' }, { value: 'funding', label: 'Funding' }, { value: 'logistics', label: 'Logistics' }, { value: 'other', label: 'Something else' }];

export default async function PartnersPage() {
  const u = await requireCan('partners:manage');
  const d = await partnersOverview(u);
  const isProducer = ['producer', 'pro'].includes(u.orgType ?? '');
  const open = d.opportunities.filter((o) => o.o.status === 'open');
  const incoming = d.applications.filter((a) => a.ownerOrg === d.mine);
  const mineSent = d.applications.filter((a) => a.a.orgId === d.mine);
  return (
    <>
      <PageHeader title="Partnerships" description="Producers say where they need help with collection and recovery. Community groups, NGOs and operators respond with what they can do."
        actions={isProducer && <FormDialog trigger="Post an opportunity" title="Post an opportunity" action={postOpportunityAction} submit="Post" fields={[{ name: 'title', label: 'Title', span: 2, placeholder: 'Bottle collection around Kasarani schools' }, { name: 'description', label: 'What you need', type: 'textarea', rows: 4 }]} />} />
      <Ledger items={[{ label: 'Open opportunities', value: fmtInt(open.length) }, { label: isProducer ? 'Applications received' : 'Applications you sent', value: fmtInt(isProducer ? incoming.length : mineSent.length) }, { label: 'Accepted', value: fmtInt((isProducer ? incoming : mineSent).filter((a) => a.a.status === 'accepted').length), tone: 'ok' }]} />
      <Section title="Opportunities">
        <FilteredList noun="opportunity" className="grid gap-3 md:grid-cols-2" placeholder="Search opportunities"
          sorts={[{ key: 'newest', label: 'Newest first', dir: 'desc' }, { key: 'title', label: 'Title', dir: 'asc' }]} facets={[{ key: 'org', label: 'Posted by' }]}
          empty={<EmptyState icon={Handshake} title="No open opportunities" description={isProducer ? 'Post what you need and partners can respond.' : 'Producers will post opportunities here.'} />}
          items={open.map((o) => ({ key: o.o.id, text: `${o.o.title} ${o.org} ${o.o.description}`, facets: { org: o.org }, sort: { newest: new Date(o.o.createdAt).toISOString(), title: o.o.title }, node: (
          <Panel key={o.o.id} className="grid content-between gap-3"><div><p className="text-sm text-muted">{o.org} · {fmtDate(o.o.createdAt)}</p><h3 className="mt-0.5 text-lg">{o.o.title}</h3><p className="mt-1 text-sm">{o.o.description}</p></div>
            <div>{o.o.producerOrgId === d.mine ? <ActionButton action={closeOpportunityAction} values={{ id: o.o.id }}>Close opportunity</ActionButton>
              : d.applications.some((a) => a.a.opportunityId === o.o.id && a.a.orgId === d.mine) ? <StatusBadge status="submitted" />
                : <FormDialog trigger="Offer to help" icon={false} buttonVariant="primary" title={o.o.title} description={`Tell ${o.org} how you can help.`} action={applyOpportunityAction} hidden={{ opportunityId: o.o.id }} submit="Send offer" fields={[{ name: 'kind', label: 'Kind of help', type: 'select', required: true, options: KINDS }, { name: 'supportType', label: 'Capacity', placeholder: '20 collectors, 2 tuk-tuks' }, { name: 'message', label: 'Your offer', type: 'textarea', rows: 4 }]} />}</div></Panel>) }))} />
      </Section>
      {(isProducer ? incoming : mineSent).length > 0 && (
        <Section title={isProducer ? 'Offers received' : 'Your offers'}>
          <FilteredList list noun="offer" className="divide-y divide-line overflow-hidden rounded-md border border-line bg-surface" placeholder="Search offers" facets={[{ key: 'status', label: 'Status' }]}
            items={(isProducer ? incoming : mineSent).map((a) => ({ key: a.a.id, text: `${a.org} ${a.title} ${a.a.kind} ${a.a.supportType ?? ''} ${a.a.message}`, facets: { status: a.a.status }, node: (
            <li key={a.a.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 text-sm"><div className="max-w-[60ch]"><p className="font-medium">{isProducer ? a.org : a.title}</p><p className="text-muted">{isProducer ? a.title : ''} · {a.a.kind}{a.a.supportType ? ` · ${a.a.supportType}` : ''}</p><p className="mt-1">{a.a.message}</p></div>
              <div className="flex items-center gap-2"><StatusBadge status={a.a.status} />{isProducer && a.a.status === 'pending' && <><ActionButton action={decidePartnerAction} values={{ applicationId: a.a.id, decision: 'accepted' }} variant="primary">Accept</ActionButton><ActionButton action={decidePartnerAction} values={{ applicationId: a.a.id, decision: 'declined' }}>Decline</ActionButton></>}</div></li>) }))} />
        </Section>)}
    </>
  );
}
