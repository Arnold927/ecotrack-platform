import Link from 'next/link';
import { requireCan } from '@/server/auth/session';
import { communityHome } from '@/server/community';
import { REPORT_TYPES } from '@/domain/regulation';
import { PageHeader, Ledger, Section, Panel } from '@/components/page';
import { StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { fmtDate, fmtDec, firstName } from '@/lib/utils';

export const metadata = { title: 'Your neighbourhood' };

export default async function CommunityHome() {
  const u = await requireCan('citizen:report');
  const d = await communityHome(u);
  const open = d.mine.filter((r) => !['resolved', 'rejected'].includes(r.r.status)).length;
  return (
    <>
      <PageHeader title={`Hello, ${firstName(u.name)}`} description="Help keep your neighbourhood clean. Report a problem and follow it until it is fixed."
        actions={<Button asChild variant="action" size="lg"><Link href="/community/report">Report a problem</Link></Button>} />
      <Ledger items={[{ label: 'Your points', value: String(d.points), tone: 'primary', href: '/community/rewards' }, { label: 'Your reports open', value: String(open) }, { label: 'Reports fixed in your county, 90 days', value: String(d.city.resolved), note: `of ${d.city.total} reported` }, { label: 'Typical time to fix', value: d.city.avgHours ? (d.city.avgHours < 48 ? fmtDec(d.city.avgHours, 0) : fmtDec(d.city.avgHours / 24, 0)) : '–', unit: d.city.avgHours ? (d.city.avgHours < 48 ? 'hours' : 'days') : undefined }]} />
      <Section title="Your reports">
        {d.mine.length ? <Panel padded={false}><ul className="divide-y divide-line">{d.mine.map(({ r }) => (
          <li key={r.id}><Link href={`/community/reports/${r.id}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-sunken/60"><span><span className="font-medium">{REPORT_TYPES[r.type as keyof typeof REPORT_TYPES]?.label ?? r.type}</span><span className="text-muted"> · {r.locationText} · {fmtDate(r.createdAt)}</span></span><StatusBadge status={r.status} /></Link></li>))}</ul></Panel>
          : <Panel><p className="text-sm text-muted">You have not reported anything yet. When you see dumped waste, an overflowing bin or burning, report it and we will pass it to the right crew.</p></Panel>}
      </Section>
    </>
  );
}
