import 'server-only';
import { and, eq, sql, desc } from 'drizzle-orm';
import { z } from 'zod';
import { db, t } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import type { SessionUser } from '../auth/session';
import { ensure } from '../auth/guard';
import { notify } from '../notify';
import { datedCode } from '@/domain/codes';
import { REPORT_TYPES, distanceM } from '@/domain/regulation';

export const reportInput = z.object({
  type: z.enum(Object.keys(REPORT_TYPES) as [keyof typeof REPORT_TYPES, ...(keyof typeof REPORT_TYPES)[]], { message: 'Choose what you are reporting.' }),
  locationText: z.string().min(3, 'Say where this is.').max(200),
  details: z.string().max(1000).optional(),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lon: z.coerce.number().min(-180).max(180).optional(),
  contactPhone: z.string().max(30).optional(),
});

/** Anyone signed in with the citizen permission can report. Nearest zone and the responsible county are worked out here, not by the reporter. */
export async function submitReport(user: SessionUser, raw: z.input<typeof reportInput>) {
  ensure(user, 'citizen:report');
  const i = reportInput.parse(raw);
  return db.transaction(async (tx) => {
    const [muni] = await tx.select().from(t.organizations).where(eq(t.organizations.type, 'municipality')).limit(1);
    let zoneId: string | null = null;
    if (i.lat != null && i.lon != null) {
      const zones = await tx.select().from(t.zones).where(sql`${t.zones.lat} is not null`);
      let best = Infinity;
      for (const z of zones) { const d = distanceM({ lat: i.lat, lon: i.lon }, { lat: z.lat!, lon: z.lon! }); if (d < best && d <= Math.max(z.radiusM * 2, 3000)) { best = d; zoneId = z.id; } }
    }
    const [r] = await tx.insert(t.citizenReports).values({
      code: datedCode('CR', new Date()), municipalityOrgId: muni?.id ?? null, reporterId: user.id, contactPhone: i.contactPhone ?? null, contactEmail: user.email, type: i.type, details: i.details ?? null,
      locationText: i.locationText, lat: i.lat ?? null, lon: i.lon ?? null, status: 'new', priority: REPORT_TYPES[i.type].priority, zoneId,
    }).returning();
    await tx.insert(t.reportEvents).values({ reportId: r.id, event: 'Report received', by: user.id });
    await audit({ orgId: user.orgId, userId: user.id, action: 'citizen.reported', entity: 'citizen_report', entityId: r.id, detail: { code: r.code, type: i.type } }, tx);
    if (muni) await notify({ orgId: muni.id, title: `New report: ${REPORT_TYPES[i.type].label}`, body: i.locationText, href: `/citizen-reports/${r.id}`, kind: 'citizen' }, tx);
    return r;
  });
}

export const triageInput = z.object({
  reportId: z.string().uuid(),
  status: z.enum(['acknowledged', 'assigned', 'in_progress', 'resolved', 'rejected']),
  priority: z.enum(['low', 'normal', 'high', 'urgent']).optional(),
  assignedOrgId: z.string().uuid().optional(),
  note: z.string().max(500).optional(),
});

export async function triageReport(user: SessionUser, raw: z.input<typeof triageInput>) {
  ensure(user, 'citizen:triage');
  const i = triageInput.parse(raw);
  if (i.status === 'assigned' && !i.assignedOrgId) throw new UserError('Choose who should respond.');
  if (i.status === 'rejected' && !i.note?.trim()) throw new UserError('Tell the reporter why it was closed.');
  return db.transaction(async (tx) => {
    const [r] = await tx.select().from(t.citizenReports).where(eq(t.citizenReports.id, i.reportId)).for('update');
    if (!r) throw new UserError('Report not found.');
    if (['resolved', 'rejected'].includes(r.status)) throw new UserError('This report is closed.');
    const now = new Date();
    await tx.update(t.citizenReports).set({
      status: i.status, priority: i.priority ?? r.priority, assignedOrgId: i.assignedOrgId ?? r.assignedOrgId, assignedNote: i.note ?? r.assignedNote,
      firstResponseAt: r.firstResponseAt ?? now, resolvedAt: i.status === 'resolved' ? now : r.resolvedAt,
    }).where(eq(t.citizenReports.id, r.id));
    const label = { acknowledged: 'Acknowledged', assigned: 'Assigned for action', in_progress: 'Work started', resolved: 'Marked resolved', rejected: 'Closed' }[i.status];
    await tx.insert(t.reportEvents).values({ reportId: r.id, event: `${label}${i.note ? `: ${i.note}` : ''}`, by: user.id });
    await audit({ orgId: user.orgId, userId: user.id, action: `citizen.${i.status}`, entity: 'citizen_report', entityId: r.id, detail: { code: r.code, assignedOrgId: i.assignedOrgId ?? null } }, tx);
    if (r.reporterId) await notify({ userId: r.reporterId, title: `Your report ${r.code}: ${label.toLowerCase()}`, body: i.note ?? undefined, href: '/community', kind: 'citizen' }, tx);
    if (i.status === 'assigned' && i.assignedOrgId) await notify({ orgId: i.assignedOrgId, title: `Assigned: ${REPORT_TYPES[r.type as keyof typeof REPORT_TYPES]?.label ?? r.type}`, body: r.locationText, href: `/citizen-reports/${r.id}`, kind: 'citizen' }, tx);
    if (i.status === 'resolved' && r.reporterId) {
      await tx.insert(t.pointsLedger).values({ userId: r.reporterId, delta: 20, reason: 'Report resolved', refId: r.id });
      await tx.update(t.users).set({ points: sql`${t.users.points} + 20` }).where(eq(t.users.id, r.reporterId));
    }
    return { status: i.status };
  });
}

/** The assigned contractor can update progress on its own jobs. */
export async function contractorUpdate(user: SessionUser, reportId: string, status: 'in_progress' | 'resolved', note?: string) {
  ensure(user, 'compliance:read');
  const [r] = await db.select().from(t.citizenReports).where(eq(t.citizenReports.id, reportId));
  if (!r || r.assignedOrgId !== user.orgId) throw new UserError('This job is not assigned to your organisation.');
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx.update(t.citizenReports).set({ status, firstResponseAt: r.firstResponseAt ?? now, resolvedAt: status === 'resolved' ? now : null }).where(eq(t.citizenReports.id, r.id));
    await tx.insert(t.reportEvents).values({ reportId: r.id, event: `${status === 'resolved' ? 'Contractor marked resolved' : 'Contractor started work'}${note ? `: ${note}` : ''}`, by: user.id });
    await audit({ orgId: user.orgId, userId: user.id, action: `citizen.contractor_${status}`, entity: 'citizen_report', entityId: r.id, detail: { code: r.code } }, tx);
    if (r.municipalityOrgId) await notify({ orgId: r.municipalityOrgId, title: `${r.code} ${status === 'resolved' ? 'completed' : 'started'} by contractor`, href: `/citizen-reports/${r.id}`, kind: 'citizen' }, tx);
    if (status === 'resolved' && r.reporterId) {
      await tx.insert(t.pointsLedger).values({ userId: r.reporterId, delta: 20, reason: 'Report resolved', refId: r.id });
      await tx.update(t.users).set({ points: sql`${t.users.points} + 20` }).where(eq(t.users.id, r.reporterId));
      await notify({ userId: r.reporterId, title: `Your report ${r.code} was resolved`, href: '/community', kind: 'citizen' }, tx);
    }
  });
}

export async function giveFeedback(user: SessionUser, reportId: string, rating: number, note?: string) {
  const [r] = await db.select().from(t.citizenReports).where(eq(t.citizenReports.id, reportId));
  if (!r || r.reporterId !== user.id) throw new UserError('Report not found.');
  if (r.status !== 'resolved') throw new UserError('You can rate a report once it is resolved.');
  if (!(rating >= 1 && rating <= 5)) throw new UserError('Choose a rating from 1 to 5.');
  await db.update(t.citizenReports).set({ feedbackRating: rating, feedbackNote: note ?? null }).where(eq(t.citizenReports.id, r.id));
  await audit({ orgId: user.orgId, userId: user.id, action: 'citizen.feedback', entity: 'citizen_report', entityId: r.id, detail: { rating } });
}

export async function listReports(user: SessionUser, opts: { mine?: boolean } = {}) {
  const scope = opts.mine ? eq(t.citizenReports.reporterId, user.id)
    : ['municipality', 'platform_admin', 'nema_officer'].includes(user.role) ? sql`true`
    : eq(t.citizenReports.assignedOrgId, user.orgId ?? '00000000-0000-0000-0000-000000000000');
  return db.select({ r: t.citizenReports, zone: t.zones.name, assignee: t.organizations.name }).from(t.citizenReports)
    .leftJoin(t.zones, eq(t.zones.id, t.citizenReports.zoneId)).leftJoin(t.organizations, eq(t.organizations.id, t.citizenReports.assignedOrgId)).where(scope).orderBy(desc(t.citizenReports.createdAt));
}
export async function getReport(user: SessionUser, id: string) {
  const row = (await listReports(user, { mine: user.role === 'community_user' || user.role === 'client_user' })).find((r) => r.r.id === id);
  if (!row) return null;
  const events = await db.select({ e: t.reportEvents, by: t.users.name }).from(t.reportEvents).leftJoin(t.users, eq(t.users.id, t.reportEvents.by)).where(eq(t.reportEvents.reportId, id)).orderBy(t.reportEvents.createdAt);
  return { ...row, events };
}
export { and };
