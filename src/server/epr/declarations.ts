import 'server-only';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, t } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import type { SessionUser } from '../auth/session';
import { ensure } from '../auth/guard';
import { notify } from '../notify';
import { calcDeclaration, creditCovers, type Calc } from '@/domain/epr';
import { issueInvoice } from '../finance/invoices';
import { producerFor } from './producers';
import { getPolicy } from './policy';

export const declareInput = z.object({
  period: z.string().regex(/^\d{4}-Q[1-4]$/, 'Choose a quarter.'),
  lines: z.array(z.object({ material: z.string().min(1), tonnes: z.coerce.number().min(0) })).min(1, 'Add at least one material.'),
  creditIds: z.array(z.string().uuid()).default([]),
});

/** Credits the producer owns and has not yet spent, with the stream that decides what they can cover. */
export async function ownedCredits(orgId: string) {
  return db.select({ c: t.recoveryCredits, stream: t.processingBatches.stream, batchCode: t.processingBatches.code }).from(t.recoveryCredits)
    .innerJoin(t.processingBatches, eq(t.processingBatches.id, t.recoveryCredits.batchId))
    .where(and(eq(t.recoveryCredits.ownerOrgId, orgId), inArray(t.recoveryCredits.status, ['issued', 'listed']))).orderBy(t.recoveryCredits.createdAt);
}

export async function submitDeclaration(user: SessionUser, raw: z.input<typeof declareInput>) {
  ensure(user, 'epr:producer');
  const prod = await producerFor(user);
  if (!prod) throw new UserError('Register your organisation as a producer first.');
  if (prod.status !== 'active') throw new UserError('Your registration must be approved before you can declare.');
  const i = declareInput.parse(raw);
  return db.transaction(async (tx) => {
    const [existing] = await tx.select().from(t.eprDeclarations).where(and(eq(t.eprDeclarations.producerId, prod.id), eq(t.eprDeclarations.period, i.period), inArray(t.eprDeclarations.status, ['submitted', 'approved'])));
    if (existing) throw new UserError(`You already declared ${i.period}. It is ${existing.status}.`);
    const rates = await tx.select().from(t.eprFeeRates);
    const policy = await getPolicy(tx);
    const credits = i.creditIds.length ? await tx.select({ c: t.recoveryCredits, stream: t.processingBatches.stream }).from(t.recoveryCredits).innerJoin(t.processingBatches, eq(t.processingBatches.id, t.recoveryCredits.batchId)).where(inArray(t.recoveryCredits.id, i.creditIds)).for('update') : [];
    if (credits.length !== i.creditIds.length) throw new UserError('One of the selected credits no longer exists.');
    for (const c of credits) {
      if (c.c.ownerOrgId !== user.orgId) throw new UserError('You can only redeem credits your organisation owns.');
      if (!['issued', 'listed'].includes(c.c.status)) throw new UserError(`Credit ${c.c.serial} has already been used.`);
      if (!i.lines.some((l) => creditCovers(c.stream, l.material))) throw new UserError(`Credit ${c.c.serial} cannot cover any material in this declaration.`);
    }
    let calc: Calc;
    try { calc = calcDeclaration(i.lines, rates.map((r) => ({ material: r.material, ratePerTonneKes: r.ratePerTonneKes, targetRecoveryPct: r.targetRecoveryPct })), credits.map((c) => ({ tonnes: c.c.tonnes, stream: c.stream })), policy); }
    catch (e) { throw new UserError((e as Error).message); }
    // Credits are only spent when they count, so a producer never loses one for nothing.
    if (credits.length && !policy.creditsOffset) throw new UserError('Recovery credits do not count toward the fee under the current rules. Remove them and declare again.');
    if (credits.length && calc.exempt) throw new UserError(`Your placements are under ${policy.exemptBelowTonnes} t, so no fee is due and no credits are needed. Remove the credits and declare again.`);
    const now = new Date();
    const [d] = await tx.insert(t.eprDeclarations).values({ producerId: prod.id, period: i.period, status: 'submitted', lines: { ...calc, creditIds: i.creditIds }, feeKes: calc.feeKes, submittedAt: now }).returning();
    for (const c of credits) {
      await tx.update(t.recoveryCredits).set({ status: 'redeemed', redeemedByProducerId: prod.id, redeemedAt: now }).where(eq(t.recoveryCredits.id, c.c.id));
      await tx.insert(t.creditTransactions).values({ creditId: c.c.id, type: 'redeemed', fromOrgId: user.orgId, toOrgId: null });
    }
    await audit({ orgId: user.orgId, userId: user.id, action: 'epr.declared', entity: 'epr_declaration', entityId: d.id, detail: { period: i.period, placedTonnes: calc.placedTonnes, feeKes: calc.feeKes, credits: credits.map((c) => c.c.serial) } }, tx);
    const regs = await tx.select({ id: t.organizations.id }).from(t.organizations).where(eq(t.organizations.type, 'regulator'));
    for (const r of regs) await notify({ orgId: r.id, title: `${user.orgName} declared ${i.period}`, body: `${calc.placedTonnes} t placed on the market.`, href: '/epr/oversight', kind: 'epr' }, tx);
    return d;
  });
}

export async function reviewDeclaration(user: SessionUser, declarationId: string, decision: 'approve' | 'reject', note?: string) {
  ensure(user, 'epr:regulate');
  if (decision === 'reject' && !note?.trim()) throw new UserError('Tell the producer what to correct.');
  return db.transaction(async (tx) => {
    const [d] = await tx.select().from(t.eprDeclarations).where(eq(t.eprDeclarations.id, declarationId)).for('update');
    if (!d) throw new UserError('Declaration not found.');
    if (d.status !== 'submitted') throw new UserError('This declaration has already been reviewed.');
    const [prod] = await tx.select().from(t.producers).where(eq(t.producers.id, d.producerId));
    const [org] = await tx.select().from(t.organizations).where(eq(t.organizations.id, prod.orgId));
    const stored = d.lines;
    let invoiceId: string | null = null;
    if (decision === 'approve') {
      if (d.feeKes > 0) {
        const issuer = user.orgId ?? (await tx.select({ id: t.organizations.id }).from(t.organizations).where(eq(t.organizations.type, 'regulator')).limit(1))[0]?.id;
        if (!issuer) throw new UserError('No regulator organisation to issue the invoice.');
        const inv = await issueInvoice(tx, { orgId: issuer, kind: 'epr_fee', billToName: org.name, payerOrgId: org.id, revenueAccount: '4200', userId: user.id, dueInDays: 30,
          lines: invoiceLines(stored, d.period), notes: `Extended producer responsibility fee for ${d.period}.` });
        invoiceId = inv.id;
      }
    } else {
      // A rejected declaration gives its credits back so the producer can correct and resubmit.
      for (const id of stored.creditIds ?? []) {
        await tx.update(t.recoveryCredits).set({ status: 'issued', redeemedByProducerId: null, redeemedAt: null }).where(and(eq(t.recoveryCredits.id, id), eq(t.recoveryCredits.status, 'redeemed')));
        await tx.insert(t.creditTransactions).values({ creditId: id, type: 'returned', toOrgId: org.id });
      }
    }
    await tx.update(t.eprDeclarations).set({ status: decision === 'approve' ? 'approved' : 'rejected', reviewNote: note ?? null, reviewedBy: user.id, invoiceId }).where(eq(t.eprDeclarations.id, d.id));
    await audit({ orgId: user.orgId, userId: user.id, action: `epr.declaration_${decision}d`, entity: 'epr_declaration', entityId: d.id, detail: { period: d.period, producer: org.name, feeKes: d.feeKes, note: note ?? null } }, tx);
    await notify({ orgId: org.id, title: decision === 'approve' ? `Declaration ${d.period} approved` : `Declaration ${d.period} needs changes`, body: note ?? (d.feeKes > 0 ? `Fee of KES ${d.feeKes.toLocaleString('en-KE')} invoiced.` : 'No fee due.'), href: '/epr', kind: 'epr' }, tx);
    return { status: decision === 'approve' ? 'approved' : 'rejected', invoiceId };
  });
}

export async function listDeclarations(user: SessionUser) {
  const scope = ['nema_officer', 'platform_admin'].includes(user.role) ? sql`true` : sql`${t.producers.orgId} = ${user.orgId}`;
  return db.select({ d: t.eprDeclarations, org: t.organizations.name, invoiceNo: t.invoices.number, invoiceStatus: t.invoices.status, invoicePaid: t.invoices.amountPaid, invoiceTotal: t.invoices.total })
    .from(t.eprDeclarations).innerJoin(t.producers, eq(t.producers.id, t.eprDeclarations.producerId)).innerJoin(t.organizations, eq(t.organizations.id, t.producers.orgId)).leftJoin(t.invoices, eq(t.invoices.id, t.eprDeclarations.invoiceId))
    .where(scope).orderBy(desc(t.eprDeclarations.createdAt));
}

/** Invoice lines from the workings stored with the declaration, so the invoice always equals the fee the producer saw. */
export function invoiceLines(stored: Calc, period: string) {
  const placed = stored.policy?.basis === 'placed';
  const lines = stored.lines.filter((l) => l.feeKes > 0).map((l) => ({
    description: placed ? `${l.material}: ${l.shortfallTonnes} t placed on the market and not covered by credits (${period})` : `${l.material}: ${l.shortfallTonnes} t below the recovery target (${period})`,
    qty: l.shortfallTonnes, unitPrice: l.rate,
  }));
  if (stored.minimumApplied) {
    const sum = Math.round(stored.lines.reduce((a, l) => a + l.feeKes, 0) * 100) / 100;
    lines.push({ description: `Minimum fee for ${period}, topped up to KES ${stored.feeKes.toLocaleString('en-KE')}`, qty: 1, unitPrice: Math.round((stored.feeKes - sum) * 100) / 100 });
  }
  return lines;
}
