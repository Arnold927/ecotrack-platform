import 'server-only';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db, t } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import type { SessionUser } from '../auth/session';
import { ensure } from '../auth/guard';
import { ownOrg } from '../scope';
import { notify } from '../notify';
import { post } from '../finance/ledger';
import { computePayslip, DEFAULT_RATES, type PayrollRates } from '@/domain/payroll';
import { periodBounds, r2 } from '@/domain/finance';

/** Organisation-specific rates, if a settings override exists, else the defaults. */
export async function ratesFor(orgId: string): Promise<PayrollRates> {
  const [o] = await db.select({ s: t.organizations.settings }).from(t.organizations).where(eq(t.organizations.id, orgId));
  const over = (o?.s as { payrollRates?: Partial<PayrollRates> } | undefined)?.payrollRates;
  return { ...DEFAULT_RATES, ...(over ?? {}) };
}

export const runInput = z.object({ period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Choose a month.') });

export async function createRun(user: SessionUser, raw: z.input<typeof runInput>) {
  ensure(user, 'hr:write');
  const { period } = runInput.parse(raw);
  if (!user.orgId) throw new UserError('Only organisation accounts run payroll.');
  const orgId = user.orgId;
  const rates = await ratesFor(orgId);
  return db.transaction(async (tx) => {
    const [dup] = await tx.select({ id: t.payrollRuns.id }).from(t.payrollRuns).where(and(eq(t.payrollRuns.orgId, orgId), eq(t.payrollRuns.period, period)));
    if (dup) throw new UserError(`Payroll for ${period} already exists.`);
    const emps = await tx.select().from(t.employees).where(and(eq(t.employees.orgId, orgId), eq(t.employees.status, 'active')));
    const pay = emps.filter((e) => e.grossSalaryKes > 0);
    if (!pay.length) throw new UserError('No active employees have a salary set.');
    const adv = await tx.select().from(t.salaryAdvances).where(and(inArray(t.salaryAdvances.employeeId, pay.map((e) => e.id)), eq(t.salaryAdvances.status, 'approved')));
    const [run] = await tx.insert(t.payrollRuns).values({ orgId, period, status: 'draft' }).returning();
    let gross = 0, net = 0;
    const rows = pay.map((e) => {
      const owed = r2(adv.filter((a) => a.employeeId === e.id).reduce((s, a) => s + a.amountKes, 0));
      // Never take more than the employee earns: recovery waits for the next month when pay is too low.
      const base = computePayslip(e.grossSalaryKes, rates);
      const recover = Math.min(owed, Math.max(0, base.net));
      const p = computePayslip(e.grossSalaryKes, rates, recover);
      gross += p.gross; net += p.net;
      return { runId: run.id, employeeId: e.id, gross: p.gross, paye: p.paye, nssf: p.nssf, shif: p.shif, housingLevy: p.housingLevy, otherDeductions: recover, net: p.net, breakdown: { taxable: p.taxable, taxBeforeRelief: p.taxBeforeRelief, employerNssf: p.employerNssf, employerHousing: p.employerHousing, advancesOwed: owed } };
    });
    await tx.insert(t.payslips).values(rows);
    await tx.update(t.payrollRuns).set({ totalGross: r2(gross), totalNet: r2(net) }).where(eq(t.payrollRuns.id, run.id));
    await audit({ orgId, userId: user.id, action: 'payroll.created', entity: 'payroll', entityId: run.id, detail: { period, employees: rows.length, gross: r2(gross) } }, tx);
    return run;
  });
}

export async function deleteDraft(user: SessionUser, runId: string) {
  ensure(user, 'hr:write');
  const [r] = await db.select().from(t.payrollRuns).where(and(eq(t.payrollRuns.id, runId), ownOrg(user, t.payrollRuns.orgId)));
  if (!r) throw new UserError('Payroll run not found.');
  if (r.status !== 'draft') throw new UserError('Only a draft can be discarded.');
  await db.delete(t.payrollRuns).where(eq(t.payrollRuns.id, runId));
  await audit({ orgId: r.orgId, userId: user.id, action: 'payroll.discarded', entity: 'payroll', entityId: runId, detail: { period: r.period } });
}

/**
 * Approval posts the payroll to the books and recovers advances. The person who prepared the run cannot approve it.
 * Employer NSSF and housing levy are costs on top of gross pay; every statutory amount goes to a payable account until it is remitted.
 */
export async function approveRun(user: SessionUser, runId: string) {
  ensure(user, 'finance:approve');
  ensure(user, 'hr:read');
  return db.transaction(async (tx) => {
    const [run] = await tx.select().from(t.payrollRuns).where(eq(t.payrollRuns.id, runId)).for('update');
    if (!run || (user.role !== 'platform_admin' && run.orgId !== user.orgId)) throw new UserError('Payroll run not found.');
    if (run.status !== 'draft') throw new UserError('This run has already been approved.');
    const [created] = await tx.select({ by: t.auditLog.userId }).from(t.auditLog).where(and(eq(t.auditLog.action, 'payroll.created'), eq(t.auditLog.entityId, runId)));
    if (created?.by === user.id) throw new UserError('You prepared this payroll, so someone else has to approve it.');
    const slips = await tx.select().from(t.payslips).where(eq(t.payslips.runId, runId));
    const adv = await tx.select().from(t.salaryAdvances).where(and(inArray(t.salaryAdvances.employeeId, slips.map((s) => s.employeeId)), eq(t.salaryAdvances.status, 'approved')));
    for (const s of slips) {
      const owed = r2(adv.filter((a) => a.employeeId === s.employeeId).reduce((a, x) => a + x.amountKes, 0));
      if (owed !== (s.breakdown.advancesOwed ?? 0)) throw new UserError('Advances changed after this draft was prepared. Discard it and prepare it again.');
    }
    const sum = (f: (s: (typeof slips)[number]) => number) => r2(slips.reduce((a, s) => a + f(s), 0));
    const gross = sum((s) => s.gross), paye = sum((s) => s.paye), nssf = sum((s) => s.nssf), shif = sum((s) => s.shif), ahl = sum((s) => s.housingLevy);
    const erNssf = sum((s) => s.breakdown.employerNssf ?? 0), erAhl = sum((s) => s.breakdown.employerHousing ?? 0), recovered = sum((s) => s.otherDeductions), net = sum((s) => s.net);
    const { to } = periodBounds(run.period);
    await post(tx, { orgId: run.orgId, date: new Date(to), memo: `Payroll ${run.period}`, source: 'payroll', sourceId: run.id, userId: user.id, lines: [
      { code: '5100', debit: gross }, { code: '5110', debit: r2(erNssf + erAhl) },
      { code: '2200', credit: paye }, { code: '2210', credit: r2(nssf + erNssf) }, { code: '2220', credit: shif }, { code: '2230', credit: r2(ahl + erAhl) },
      { code: '1200', credit: recovered }, { code: '2300', credit: net },
    ] });
    // Advances taken now count as recovered. Only those fully covered are marked; a partial recovery leaves the advance open.
    for (const s of slips) {
      let left = s.otherDeductions;
      for (const a of adv.filter((x) => x.employeeId === s.employeeId).sort((p, q) => p.createdAt.getTime() - q.createdAt.getTime())) {
        if (left + 0.005 >= a.amountKes) { await tx.update(t.salaryAdvances).set({ status: 'recovered' }).where(eq(t.salaryAdvances.id, a.id)); left = r2(left - a.amountKes); }
      }
    }
    await tx.update(t.payrollRuns).set({ status: 'approved', approvedBy: user.id, approvedAt: new Date(), totalGross: gross, totalNet: net }).where(eq(t.payrollRuns.id, runId));
    await audit({ orgId: run.orgId, userId: user.id, action: 'payroll.approved', entity: 'payroll', entityId: runId, detail: { period: run.period, gross, net, paye, nssf: r2(nssf + erNssf), shif, ahl: r2(ahl + erAhl) } }, tx);
    const staff = await tx.select({ u: t.employees.userId }).from(t.employees).where(inArray(t.employees.id, slips.map((s) => s.employeeId)));
    for (const e of staff) if (e.u) await notify({ userId: e.u, title: `Your ${run.period} payslip is ready`, href: '/hr/me', kind: 'payslip' }, tx);
  });
}

export const payRunInput = z.object({ runId: z.string().uuid(), method: z.enum(['mpesa', 'bank', 'cash']) });
export async function markRunPaid(user: SessionUser, raw: z.input<typeof payRunInput>) {
  ensure(user, 'finance:write');
  const i = payRunInput.parse(raw);
  return db.transaction(async (tx) => {
    const [run] = await tx.select().from(t.payrollRuns).where(eq(t.payrollRuns.id, i.runId)).for('update');
    if (!run || (user.role !== 'platform_admin' && run.orgId !== user.orgId)) throw new UserError('Payroll run not found.');
    if (run.status !== 'approved') throw new UserError(run.status === 'paid' ? 'Salaries are already marked as paid.' : 'Approve the payroll first.');
    await tx.update(t.payrollRuns).set({ status: 'paid' }).where(eq(t.payrollRuns.id, run.id));
    await post(tx, { orgId: run.orgId, memo: `Salaries paid, ${run.period} (${i.method})`, source: 'payroll_payment', sourceId: run.id, userId: user.id, lines: [{ code: '2300', debit: run.totalNet }, { code: i.method === 'cash' ? '1000' : '1010', credit: run.totalNet }] });
    await audit({ orgId: run.orgId, userId: user.id, action: 'payroll.paid', entity: 'payroll', entityId: run.id, detail: { period: run.period, net: run.totalNet, method: i.method } }, tx);
  });
}

export async function payrollOverview(user: SessionUser) {
  ensure(user, 'hr:write');
  const runs = await db.select().from(t.payrollRuns).where(ownOrg(user, t.payrollRuns.orgId)).orderBy(desc(t.payrollRuns.period));
  const rates = user.orgId ? await ratesFor(user.orgId) : DEFAULT_RATES;
  return { runs, rates };
}

export async function runDetail(user: SessionUser, id: string) {
  ensure(user, 'hr:write');
  const [run] = await db.select().from(t.payrollRuns).where(and(eq(t.payrollRuns.id, id), ownOrg(user, t.payrollRuns.orgId)));
  if (!run) return null;
  const slips = await db.select({ p: t.payslips, name: t.employees.name, title: t.employees.jobTitle }).from(t.payslips).innerJoin(t.employees, eq(t.employees.id, t.payslips.employeeId)).where(eq(t.payslips.runId, id)).orderBy(t.employees.name);
  const sum = (f: (s: (typeof slips)[number]['p']) => number) => r2(slips.reduce((a, s) => a + f(s.p), 0));
  const totals = { gross: sum((s) => s.gross), paye: sum((s) => s.paye), nssfEmp: sum((s) => s.nssf), nssfEr: sum((s) => s.breakdown.employerNssf ?? 0), shif: sum((s) => s.shif), ahlEmp: sum((s) => s.housingLevy), ahlEr: sum((s) => s.breakdown.employerHousing ?? 0), advances: sum((s) => s.otherDeductions), net: sum((s) => s.net) };
  const [preparer] = await db.select({ by: t.users.name }).from(t.auditLog).leftJoin(t.users, eq(t.users.id, t.auditLog.userId)).where(and(eq(t.auditLog.action, 'payroll.created'), eq(t.auditLog.entityId, id)));
  const [approver] = run.approvedBy ? await db.select({ name: t.users.name }).from(t.users).where(eq(t.users.id, run.approvedBy)) : [];
  return { run, slips, totals, preparedBy: preparer?.by ?? null, approvedBy: approver?.name ?? null };
}

export async function payslipFor(user: SessionUser, payslipId: string) {
  const [row] = await db.select({ p: t.payslips, e: t.employees, run: t.payrollRuns, org: t.organizations }).from(t.payslips).innerJoin(t.employees, eq(t.employees.id, t.payslips.employeeId)).innerJoin(t.payrollRuns, eq(t.payrollRuns.id, t.payslips.runId)).innerJoin(t.organizations, eq(t.organizations.id, t.payrollRuns.orgId)).where(eq(t.payslips.id, payslipId));
  if (!row) return null;
  const own = row.e.userId === user.id;
  const hr = (user.role === 'platform_admin' || user.orgId === row.run.orgId) && ['administrator', 'accountant', 'platform_admin'].includes(user.role);
  if (!own && !hr) return null;
  if (own && !hr && row.run.status === 'draft') return null;
  return row;
}
