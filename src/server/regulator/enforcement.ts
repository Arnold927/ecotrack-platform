import 'server-only';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, t, type Db, type Tx } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import type { SessionUser } from '../auth/session';
import { ensure } from '../auth/guard';
import { notify } from '../notify';
import { datedCode } from '@/domain/codes';
import { CASE_FLOW, SEVERITY_PENALTY } from '@/domain/regulation';
import { issueInvoice } from '../finance/invoices';

export const caseInput = z.object({
  targetOrgId: z.string().uuid('Choose the organisation.'),
  inspectionId: z.string().uuid().optional(),
  violation: z.string().min(5, 'Describe the violation.').max(1000),
  severity: z.enum(['minor', 'major', 'critical']),
  penaltyKes: z.coerce.number().min(0).max(10_000_000).optional(),
  dueAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export async function openCase(user: SessionUser, raw: z.input<typeof caseInput>, outer?: Tx | Db) {
  ensure(user, 'enforcement:manage');
  const i = caseInput.parse(raw);
  const run = async (tx: Tx | Db) => {
    const due = i.dueAt ?? new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10);
    const [org] = await tx.select().from(t.organizations).where(eq(t.organizations.id, i.targetOrgId));
    if (!org) throw new UserError('Organisation not found.');
    const [c] = await tx.insert(t.enforcementCases).values({
      code: datedCode('ENF', new Date()), targetOrgId: org.id, inspectionId: i.inspectionId ?? null, violation: i.violation, severity: i.severity, status: 'open',
      penaltyKes: i.penaltyKes ?? SEVERITY_PENALTY[i.severity], dueAt: due, timeline: [{ at: new Date().toISOString(), by: user.name, event: 'Case opened' }],
    }).returning();
    await audit({ orgId: user.orgId, userId: user.id, action: 'enforcement.opened', entity: 'enforcement_case', entityId: c.id, detail: { code: c.code, target: org.name, severity: i.severity, penaltyKes: c.penaltyKes } }, tx as Tx);
    await notify({ orgId: org.id, title: `Enforcement case ${c.code} opened`, body: i.violation, href: '/compliance', kind: 'enforcement' }, tx);
    return c;
  };
  return outer ? run(outer) : db.transaction(run);
}

export const advanceInput = z.object({
  caseId: z.string().uuid(),
  action: z.enum(['issue_notice', 'invoice_penalty', 'escalate', 'waive', 'resolve']),
  note: z.string().max(1000).optional(),
});

export async function advanceCase(user: SessionUser, raw: z.input<typeof advanceInput>) {
  ensure(user, 'enforcement:manage');
  const i = advanceInput.parse(raw);
  return db.transaction(async (tx) => {
    const [c] = await tx.select().from(t.enforcementCases).where(eq(t.enforcementCases.id, i.caseId)).for('update');
    if (!c) throw new UserError('Case not found.');
    if (!(CASE_FLOW[c.status] ?? []).includes(i.action)) throw new UserError(`This case is ${c.status.replace('_', ' ')}. That step is not available.`);
    if ((i.action === 'waive' || i.action === 'resolve') && !i.note?.trim()) throw new UserError('Add a short note for the record.');
    const [org] = await tx.select().from(t.organizations).where(eq(t.organizations.id, c.targetOrgId));
    const timeline = [...c.timeline];
    const stamp = (event: string) => timeline.push({ at: new Date().toISOString(), by: user.name, event });
    let status = c.status; let invoiceId = c.invoiceId; let resolution = c.resolution; let penalty = c.penaltyKes;
    switch (i.action) {
      case 'issue_notice': status = 'notice_issued'; stamp(`Notice issued${i.note ? `: ${i.note}` : ''}`); break;
      case 'invoice_penalty': {
        if (!(c.penaltyKes > 0)) throw new UserError('This case has no penalty to invoice.');
        const issuer = user.orgId ?? (await tx.select({ id: t.organizations.id }).from(t.organizations).where(eq(t.organizations.type, 'regulator')).limit(1))[0]?.id;
        if (!issuer) throw new UserError('No regulator organisation to issue the invoice.');
        const inv = await issueInvoice(tx, { orgId: issuer, kind: 'penalty', billToName: org.name, payerOrgId: org.id, revenueAccount: '4200', userId: user.id, dueInDays: 30,
          lines: [{ description: `Penalty for case ${c.code}: ${c.violation.slice(0, 80)}`, qty: 1, unitPrice: c.penaltyKes }] });
        invoiceId = inv.id; status = 'penalty_invoiced'; stamp(`Penalty of KES ${c.penaltyKes.toLocaleString('en-KE')} invoiced (${inv.number})`); break;
      }
      case 'escalate': status = 'escalated'; stamp(`Escalated${i.note ? `: ${i.note}` : ''}`); break;
      case 'waive': status = 'resolved'; penalty = 0; resolution = `Penalty waived. ${i.note}`; stamp(`Penalty waived: ${i.note}`); break;
      case 'resolve': status = 'resolved'; resolution = i.note!; stamp(`Resolved: ${i.note}`); break;
    }
    await tx.update(t.enforcementCases).set({ status, timeline, invoiceId, resolution, penaltyKes: penalty }).where(eq(t.enforcementCases.id, c.id));
    await audit({ orgId: user.orgId, userId: user.id, action: `enforcement.${i.action}`, entity: 'enforcement_case', entityId: c.id, detail: { code: c.code, status, note: i.note ?? null } }, tx);
    await notify({ orgId: c.targetOrgId, title: `Case ${c.code}: ${status.replace('_', ' ')}`, body: i.note ?? undefined, href: '/compliance', kind: 'enforcement' }, tx);
    return { status };
  });
}

/** The cited organisation may reply to a case. The reply goes on the record. */
export async function respondToCase(user: SessionUser, caseId: string, note: string) {
  ensure(user, 'compliance:read');
  if (note.trim().length < 5) throw new UserError('Write a short reply.');
  return db.transaction(async (tx) => {
    const [c] = await tx.select().from(t.enforcementCases).where(eq(t.enforcementCases.id, caseId)).for('update');
    if (!c || (user.role !== 'platform_admin' && c.targetOrgId !== user.orgId)) throw new UserError('Case not found.');
    if (c.status === 'resolved') throw new UserError('This case is closed.');
    await tx.update(t.enforcementCases).set({ timeline: [...c.timeline, { at: new Date().toISOString(), by: user.name, event: `Reply from operator: ${note.trim()}` }] }).where(eq(t.enforcementCases.id, c.id));
    await audit({ orgId: user.orgId, userId: user.id, action: 'enforcement.responded', entity: 'enforcement_case', entityId: c.id, detail: { code: c.code } }, tx);
    const regs = await tx.select({ id: t.organizations.id }).from(t.organizations).where(eq(t.organizations.type, 'regulator'));
    for (const g of regs) await notify({ orgId: g.id, title: `Reply on case ${c.code}`, body: note.slice(0, 140), href: '/enforcement', kind: 'enforcement' }, tx);
  });
}

export async function listCases(user: SessionUser) {
  const scope = ['nema_officer', 'platform_admin'].includes(user.role) ? sql`true` : sql`${t.enforcementCases.targetOrgId} = ${user.orgId}`;
  return db.select({ c: t.enforcementCases, org: t.organizations.name, invoiceNo: t.invoices.number, invoiceStatus: t.invoices.status })
    .from(t.enforcementCases).innerJoin(t.organizations, eq(t.organizations.id, t.enforcementCases.targetOrgId)).leftJoin(t.invoices, eq(t.invoices.id, t.enforcementCases.invoiceId)).where(scope).orderBy(sql`${t.enforcementCases.createdAt} desc`);
}
