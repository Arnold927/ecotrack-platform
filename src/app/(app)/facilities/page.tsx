import { requireCan } from '@/server/auth/session';
import { listFacilities } from '@/server/queries/chain';
import { PageHeader, Ledger, Section } from '@/components/page';
import { DataTable } from '@/components/data-table';
import { MapView } from '@/components/map';
import { fmtInt, fmtKg } from '@/lib/utils';
import { can } from '@/server/rbac';
import { facilityRatings } from '@/server/ratings';

export const metadata = { title: 'Facilities' };
const COLORS: Record<string, string> = { mrf: '#2F6FDE', recycling: '#2F6FDE', compost: '#3E9B4F', landfill: '#7A6F66', transfer: '#B7791F', treatment: '#7B4FD0' };

export default async function FacilitiesPage() {
  const u = await requireCan('facilities:read');
  const rows = await listFacilities(u);
  const showRating = can(u.role, 'ratings:read');
  const ratings = showRating ? await facilityRatings(u, rows.filter((r) => r.f.type !== 'landfill').map((r) => r.f.id)) : {};
  const ratingText = (id: string, type: string) => { if (type === 'landfill') return '–'; const r = ratings[id]; return r?.rated ? `${r.grade} · ${Math.round(r.score!)}` : 'Not rated yet'; };
  const cap = fmtKg(rows.reduce((a, r) => a + (r.f.capacityKgPerDay ?? 0), 0));
  return (
    <>
      <PageHeader title="Facilities" description="Recycling, composting and disposal sites that can receive a manifest." />
      <Ledger items={[
        { label: 'Facilities', value: fmtInt(rows.length) }, { label: 'Recovery sites', value: fmtInt(rows.filter((r) => r.f.type !== 'landfill').length) },
        { label: 'Daily recovery capacity', value: cap.value, unit: `${cap.unit}/day` }, { label: 'Operational', value: fmtInt(rows.filter((r) => r.f.status === 'operational').length), tone: 'ok' },
      ]} />
      <Section title="Map"><MapView height={340} markers={rows.filter((r) => r.f.lat != null && r.f.lon != null).map((r) => ({ lat: r.f.lat!, lon: r.f.lon!, label: r.f.name, sub: `${r.f.type} · ${r.org}`, color: COLORS[r.f.type] }))} /></Section>
      <Section title="All facilities">
        <DataTable searchPlaceholder="Search facility or operator" filters={[{ key: 'type', label: 'Type' }, { key: 'status', label: 'Status' }]}
          columns={[{ key: 'name', header: 'Facility', sub: 'address' }, { key: 'type', header: 'Type' }, { key: 'org', header: 'Operated by', hideBelow: 'md' }, { key: 'accepts', header: 'Accepts', hideBelow: 'md' }, { key: 'capacity', header: 'Capacity', format: 'kg', align: 'right', hideBelow: 'lg' }, ...(showRating ? [{ key: 'rating', header: 'Eco rating', hideBelow: 'md' as const }] : []), { key: 'status', header: 'Status', format: 'status' }]}
          rows={rows.map((r) => ({ id: r.f.id, name: r.f.name, address: r.f.address, type: r.f.type, org: r.org, accepts: r.f.accepts.join(', '), capacity: r.f.capacityKgPerDay, rating: ratingText(r.f.id, r.f.type), status: r.f.status }))} />
      </Section>
    </>
  );
}
