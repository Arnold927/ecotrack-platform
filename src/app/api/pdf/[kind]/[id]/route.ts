import { getUser } from '@/server/auth/session';
import { appUrl } from '@/server/app-url';
import { can } from '@/server/rbac';
import { getManifest, getBatch } from '@/server/queries/chain';
import { manifestPdf } from '@/server/pdf/manifest';
import { batchPdf } from '@/server/pdf/batch';
import { audit } from '@/server/audit';
import { invoicePdf } from '@/server/pdf/invoice';
import { payslipPdf } from '@/server/pdf/payslip';
import { payslipFor } from '@/server/hr/payroll';
import { reportPdf } from '@/server/pdf/report';
import { reportDetail } from '@/server/reports';
import { db, t } from '@/db';
import { and, eq } from 'drizzle-orm';
import { ownOrg } from '@/server/scope';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const base = () => appUrl();

export async function GET(_req: Request, { params }: { params: Promise<{ kind: string; id: string }> }) {
  const u = await getUser();
  if (!u) return new Response('Sign in to download this document.', { status: 401 });
  const { kind, id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new Response('Not found', { status: 404 });

  let buf: Buffer, name: string;
  if (kind === 'manifest') {
    if (!can(u.role, 'manifests:read')) return new Response('Forbidden', { status: 403 });
    const d = await getManifest(u, id); if (!d) return new Response('Not found', { status: 404 });
    buf = await manifestPdf(d, base()); name = `manifest-${d.m.code}.pdf`;
  } else if (kind === 'batch') {
    if (!can(u.role, 'processing:read')) return new Response('Forbidden', { status: 403 });
    const d = await getBatch(u, id); if (!d) return new Response('Not found', { status: 404 });
    buf = await batchPdf(d, base()); name = `certificate-${d.b.code}.pdf`;
  } else if (kind === 'invoice') {
    const [inv] = await db.select().from(t.invoices).where(eq(t.invoices.id, id));
    if (!inv) return new Response('Not found', { status: 404 });
    let allowed = u.role === 'platform_admin' || (u.orgId === inv.orgId && can(u.role, 'finance:read')) || (!!inv.payerOrgId && inv.payerOrgId === u.orgId);
    if (!allowed && u.role === 'client_user' && inv.clientId) { const [c] = await db.select({ p: t.clients.portalUserId }).from(t.clients).where(and(eq(t.clients.id, inv.clientId), ownOrg(u, t.clients.orgId))); allowed = c?.p === u.id; }
    if (!allowed) return new Response('Forbidden', { status: 403 });
    const [org] = await db.select().from(t.organizations).where(eq(t.organizations.id, inv.orgId));
    buf = await invoicePdf(inv, { name: org.name, kraPin: org.kraPin, address: org.address }, base()); name = `invoice-${inv.number}.pdf`;
  } else if (kind === 'payslip') {
    const d = await payslipFor(u, id);
    if (!d) return new Response('Not found', { status: 404 });
    buf = await payslipPdf(d); name = `payslip-${d.run.period}-${d.e.name.replace(/\s+/g, '-').toLowerCase()}.pdf`;
  } else if (kind === 'report') {
    if (!can(u.role, 'reports:generate')) return new Response('Forbidden', { status: 403 });
    const d = await reportDetail(u, id); if (!d) return new Response('Not found', { status: 404 });
    buf = await reportPdf({ title: d.r.title, kind: d.r.kind, org: d.org, by: d.by, createdAt: d.r.createdAt, summary: d.r.summary, verifyToken: d.r.verifyToken, contentHash: d.r.contentHash }, base()); name = `report-${d.r.kind}-${d.r.createdAt.toISOString().slice(0, 10)}.pdf`;
  } else return new Response('Not found', { status: 404 });

  await audit({ orgId: u.orgId, userId: u.id, action: 'document.downloaded', entity: kind, entityId: id });
  return new Response(new Uint8Array(buf), { headers: { 'content-type': 'application/pdf', 'content-disposition': `attachment; filename="${name}"`, 'cache-control': 'private, no-store' } });
}
