import 'server-only';
import { and, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, t } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import type { SessionUser } from '../auth/session';
import { ensure } from '../auth/guard';
import { ownOrg } from '../scope';
import { notify } from '../notify';
import { post } from '../finance/ledger';
import { workingDays, LEAVE_TYPES, ANNUAL_LEAVE_DAYS } from '@/domain/payroll';

const iso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a valid date.');
const optText = (n: number) => z.string().max(n).optional();

export const employeeInput = z.object({
  name: z.string().min(2, 'Enter the full name.').max(100),
  jobTitle: z.string().min(2, 'Enter the job title.').max(80),
  department: z.string().min(2).max(60).default('Operations'),
  contractType: z.enum(['permanent', 'contract', 'casual']),
  grossSalaryKes: z.coerce.number().min(0, 'Pay cannot be negative.').max(5_000_000),
  startDate: iso,
  phone: optText(30), kraPin: optText(20), nssfNo: optText(20), shaNo: optText(20),
  userId: z.string().uuid().optional(),
});

export async function createEmployee(user: SessionUser, raw: z.input<typeof employeeInput>) {
  ensure(user, 'hr:write');
  const i = employeeInput.parse(raw);
  if (!user.orgId) throw new UserError('Only organisation accounts have staff.');
  return db.transaction(async (tx) => {
    if (i.userId) {
      const [u] = await tx.select({ id: t.users.id }).from(t.users).where(and(eq(t.users.id, i.userId), eq(t.users.orgId, user.orgId!)));
      if (!u) throw new UserError('That user is not in your organisation.');
      const [dup] = await tx.select({ id: t.employees.id }).from(t.employees).where(eq(t.employees.userId, i.userId));
      if (dup) throw new UserError('That user already has an employee record.');
    }
    const [e] = await tx.insert(t.employees).values({ ...i, orgId: user.orgId!, userId: i.userId ?? null }).returning();
    await audit({ orgId: user.orgId, userId: user.id, action: 'employee.created', entity: 'employee', entityId: e.id, detail: { name: e.name } }, tx);
    return e;
  });
}

export async function updateEmployee(user: SessionUser, id: string, raw: z.input<typeof employeeInput> & { status?: string }) {
  ensure(user, 'hr:write');
  const i = employeeInput.parse(raw);
  const status = z.enum(['active', 'on_leave', 'exited']).optional().parse(raw.status);
  const [before] = await db.select().from(t.employees).where(and(eq(t.employees.id, id), ownOrg(user, t.employees.orgId)));
  if (!before) throw new UserError('Employee not found.');
  const [e] = await db.update(t.employees).set({ ...i, userId: i.userId ?? before.userId, ...(status ? { status } : {}) }).where(eq(t.employees.id, id)).returning();
  await audit({ orgId: e.orgId, userId: user.id, action: 'employee.updated', entity: 'employee', entityId: e.id, detail: { salaryChanged: before.grossSalaryKes !== e.grossSalaryKes, status: e.status } });
}

/** The signed-in person's own employee record, if HR has created one for them. */
export async function myEmployee(user: SessionUser) {
  const [e] = await db.select().from(t.employees).where(eq(t.employees.userId, user.id));
  return e ?? null;
}

const today = () => new Date().toISOString().slice(0, 10);

export async function clock(user: SessionUser, dir: 'in' | 'out', pos?: { lat: number; lon: number }) {
  ensure(user, 'self:hr');
  const e = await myEmployee(user);
  if (!e) throw new UserError('HR has not set up your employee record yet.');
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(t.attendance).where(and(eq(t.attendance.employeeId, e.id), eq(t.attendance.workDate, today())));
    const now = new Date();
    if (dir === 'in') {
      if (row?.clockIn) throw new UserError('You have already clocked in today.');
      await tx.insert(t.attendance).values({ employeeId: e.id, workDate: today(), clockIn: now, lat: pos?.lat ?? null, lon: pos?.lon ?? null }).onConflictDoNothing();
    } else {
      if (!row?.clockIn) throw new UserError('Clock in first.');
      if (row.clockOut) throw new UserError('You have already clocked out today.');
      await tx.update(t.attendance).set({ clockOut: now }).where(eq(t.attendance.id, row.id));
    }
    return now;
  });
}

export const leaveInput = z.object({ type: z.enum(Object.keys(LEAVE_TYPES) as [keyof typeof LEAVE_TYPES, ...(keyof typeof LEAVE_TYPES)[]]), fromDate: iso, toDate: iso, reason: optText(300) });

export async function leaveBalance(employeeId: string, year = new Date().getUTCFullYear()) {
  const rows = await db.select().from(t.leaveRequests).where(and(eq(t.leaveRequests.employeeId, employeeId), eq(t.leaveRequests.type, 'annual'), inArray(t.leaveRequests.status, ['approved', 'pending'])));
  const used = rows.filter((r) => r.fromDate.startsWith(String(year))).reduce((a, r) => a + workingDays(r.fromDate, r.toDate), 0);
  return { entitlement: ANNUAL_LEAVE_DAYS, used, left: ANNUAL_LEAVE_DAYS - used };
}

export async function requestLeave(user: SessionUser, raw: z.input<typeof leaveInput>) {
  ensure(user, 'self:hr');
  const i = leaveInput.parse(raw);
  const e = await myEmployee(user);
  if (!e) throw new UserError('HR has not set up your employee record yet.');
  if (i.toDate < i.fromDate) throw new UserError('The end date is before the start date.');
  if (i.fromDate < today() && i.type !== 'sick') throw new UserError('Leave cannot start in the past. For sick leave, record it with the date you were off.');
  const days = workingDays(i.fromDate, i.toDate);
  if (days === 0) throw new UserError('That range has no working days.');
  const clash = await db.select({ id: t.leaveRequests.id }).from(t.leaveRequests).where(and(eq(t.leaveRequests.employeeId, e.id), inArray(t.leaveRequests.status, ['approved', 'pending']), sql`${t.leaveRequests.fromDate} <= ${i.toDate}`, sql`${t.leaveRequests.toDate} >= ${i.fromDate}`));
  if (clash.length) throw new UserError('You already have leave that overlaps these dates.');
  if (i.type === 'annual') { const b = await leaveBalance(e.id, Number(i.fromDate.slice(0, 4))); if (days > b.left) throw new UserError(`You have ${b.left} annual leave days left and asked for ${days}.`); }
  const [r] = await db.insert(t.leaveRequests).values({ employeeId: e.id, type: i.type, fromDate: i.fromDate, toDate: i.toDate, reason: i.reason ?? null }).returning();
  await notify({ orgId: e.orgId, title: `${e.name} asked for ${days} day${days === 1 ? '' : 's'} of leave`, body: `${LEAVE_TYPES[i.type]}, ${i.fromDate} to ${i.toDate}`, href: '/hr', kind: 'leave' });
  await audit({ orgId: e.orgId, userId: user.id, action: 'leave.requested', entity: 'leave', entityId: r.id, detail: { days } });
  return r;
}

export async function decideLeave(user: SessionUser, id: string, decision: 'approved' | 'declined') {
  ensure(user, 'hr:write');
  return db.transaction(async (tx) => {
    const [row] = await tx.select({ r: t.leaveRequests, e: t.employees }).from(t.leaveRequests).innerJoin(t.employees, eq(t.employees.id, t.leaveRequests.employeeId)).where(eq(t.leaveRequests.id, id)).for('update', { of: t.leaveRequests });
    if (!row || (user.role !== 'platform_admin' && row.e.orgId !== user.orgId)) throw new UserError('Request not found.');
    if (row.r.status !== 'pending') throw new UserError('This request was already decided.');
    if (row.e.userId === user.id) throw new UserError('You cannot decide your own leave.');
    await tx.update(t.leaveRequests).set({ status: decision, decidedBy: user.id }).where(eq(t.leaveRequests.id, id));
    if (row.e.userId) await notify({ userId: row.e.userId, title: `Leave ${decision}`, body: `${row.r.fromDate} to ${row.r.toDate}`, href: '/hr/me', kind: 'leave' }, tx);
    await audit({ orgId: row.e.orgId, userId: user.id, action: `leave.${decision}`, entity: 'leave', entityId: id }, tx);
  });
}

export const advanceInput = z.object({ amountKes: z.coerce.number().positive('Enter the amount.').max(500000), reason: z.string().min(3, 'Say what it is for.').max(200) });

export async function requestAdvance(user: SessionUser, raw: z.input<typeof advanceInput>) {
  ensure(user, 'self:hr');
  const i = advanceInput.parse(raw);
  const e = await myEmployee(user);
  if (!e) throw new UserError('HR has not set up your employee record yet.');
  if (e.grossSalaryKes > 0 && i.amountKes > e.grossSalaryKes * 0.5) throw new UserError('An advance cannot be more than half of your monthly pay.');
  const [open] = await db.select({ n: sql<number>`count(*)::int` }).from(t.salaryAdvances).where(and(eq(t.salaryAdvances.employeeId, e.id), eq(t.salaryAdvances.status, 'pending')));
  if (open.n > 0) throw new UserError('You already have an advance waiting for a decision.');
  const [a] = await db.insert(t.salaryAdvances).values({ employeeId: e.id, amountKes: i.amountKes, reason: i.reason, kind: 'advance' }).returning();
  await notify({ orgId: e.orgId, title: `${e.name} asked for an advance of KES ${i.amountKes.toLocaleString('en-KE')}`, href: '/hr', kind: 'advance' });
  return a;
}

/** Approving an advance pays it out (cash) and records it as money owed by the employee, recovered through the next payroll. */
export async function decideAdvance(user: SessionUser, id: string, decision: 'approved' | 'declined') {
  ensure(user, 'hr:write');
  return db.transaction(async (tx) => {
    const [row] = await tx.select({ a: t.salaryAdvances, e: t.employees }).from(t.salaryAdvances).innerJoin(t.employees, eq(t.employees.id, t.salaryAdvances.employeeId)).where(eq(t.salaryAdvances.id, id)).for('update', { of: t.salaryAdvances });
    if (!row || (user.role !== 'platform_admin' && row.e.orgId !== user.orgId)) throw new UserError('Request not found.');
    if (row.a.status !== 'pending') throw new UserError('This request was already decided.');
    if (row.e.userId === user.id) throw new UserError('You cannot decide your own advance.');
    await tx.update(t.salaryAdvances).set({ status: decision, decidedBy: user.id }).where(eq(t.salaryAdvances.id, id));
    if (decision === 'approved') await post(tx, { orgId: row.e.orgId, memo: `Salary advance to ${row.e.name}`, source: 'advance', sourceId: id, userId: user.id, lines: [{ code: '1200', debit: row.a.amountKes }, { code: '1000', credit: row.a.amountKes }] });
    if (row.e.userId) await notify({ userId: row.e.userId, title: `Advance ${decision}`, body: `KES ${row.a.amountKes.toLocaleString('en-KE')}`, href: '/hr/me', kind: 'advance' }, tx);
    await audit({ orgId: row.e.orgId, userId: user.id, action: `advance.${decision}`, entity: 'advance', entityId: id, detail: { amount: row.a.amountKes } }, tx);
  });
}

export const hrRecordInput = z.object({ employeeId: z.string().uuid(), kind: z.enum(['review', 'disciplinary']), rating: z.coerce.number().int().min(1).max(5).optional(), note: z.string().min(5, 'Write a short note.').max(1000) });
export async function addHrRecord(user: SessionUser, raw: z.input<typeof hrRecordInput>) {
  ensure(user, 'hr:write');
  const i = hrRecordInput.parse(raw);
  const [e] = await db.select().from(t.employees).where(and(eq(t.employees.id, i.employeeId), ownOrg(user, t.employees.orgId)));
  if (!e) throw new UserError('Employee not found.');
  if (i.kind === 'review' && !i.rating) throw new UserError('Give the review a rating from 1 to 5.');
  await db.insert(t.hrRecords).values({ employeeId: e.id, kind: i.kind, rating: i.kind === 'review' ? i.rating! : null, note: i.note, by: user.id });
  await audit({ orgId: e.orgId, userId: user.id, action: `hr.${i.kind}`, entity: 'employee', entityId: e.id });
}

export const jobInput = z.object({ title: z.string().min(3, 'Enter the job title.').max(80), department: optText(60) });
export async function postJob(user: SessionUser, raw: z.input<typeof jobInput>) {
  ensure(user, 'hr:write');
  const i = jobInput.parse(raw);
  if (!user.orgId) throw new UserError('Only organisation accounts can post jobs.');
  const [j] = await db.insert(t.jobPostings).values({ orgId: user.orgId, title: i.title, department: i.department ?? null }).returning();
  await audit({ orgId: user.orgId, userId: user.id, action: 'job.posted', entity: 'job', entityId: j.id });
  return j;
}
export const candidateInput = z.object({ jobId: z.string().uuid(), name: z.string().min(2).max(100), contact: optText(100) });
export const STAGES = ['applied', 'screening', 'interview', 'offer', 'hired', 'rejected'] as const;
export async function addCandidate(user: SessionUser, raw: z.input<typeof candidateInput>) {
  ensure(user, 'hr:write');
  const i = candidateInput.parse(raw);
  const [j] = await db.select().from(t.jobPostings).where(and(eq(t.jobPostings.id, i.jobId), ownOrg(user, t.jobPostings.orgId)));
  if (!j) throw new UserError('Job not found.');
  await db.insert(t.candidates).values({ jobId: j.id, name: i.name, contact: i.contact ?? null });
}
export async function moveCandidate(user: SessionUser, id: string, stage: (typeof STAGES)[number]) {
  ensure(user, 'hr:write');
  const [row] = await db.select({ c: t.candidates, j: t.jobPostings }).from(t.candidates).innerJoin(t.jobPostings, eq(t.jobPostings.id, t.candidates.jobId)).where(eq(t.candidates.id, id));
  if (!row || (user.role !== 'platform_admin' && row.j.orgId !== user.orgId)) throw new UserError('Candidate not found.');
  await db.update(t.candidates).set({ stage }).where(eq(t.candidates.id, id));
  await audit({ orgId: row.j.orgId, userId: user.id, action: 'candidate.moved', entity: 'candidate', entityId: id, detail: { stage } });
}
export async function closeJob(user: SessionUser, id: string) {
  ensure(user, 'hr:write');
  const [j] = await db.update(t.jobPostings).set({ status: 'closed' }).where(and(eq(t.jobPostings.id, id), ownOrg(user, t.jobPostings.orgId))).returning();
  if (!j) throw new UserError('Job not found.');
}

export async function hrOverview(user: SessionUser) {
  ensure(user, 'hr:read');
  const orgId = user.orgId;
  const emps = await db.select().from(t.employees).where(ownOrg(user, t.employees.orgId)).orderBy(t.employees.name);
  const ids = emps.map((e) => e.id);
  const since = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  const [leave, advances, att, jobs, users] = await Promise.all([
    db.select({ r: t.leaveRequests, name: t.employees.name }).from(t.leaveRequests).innerJoin(t.employees, eq(t.employees.id, t.leaveRequests.employeeId)).where(and(ownOrg(user, t.employees.orgId), eq(t.leaveRequests.status, 'pending'))).orderBy(t.leaveRequests.fromDate),
    db.select({ a: t.salaryAdvances, name: t.employees.name }).from(t.salaryAdvances).innerJoin(t.employees, eq(t.employees.id, t.salaryAdvances.employeeId)).where(and(ownOrg(user, t.employees.orgId), eq(t.salaryAdvances.status, 'pending'))),
    ids.length ? db.select({ employeeId: t.attendance.employeeId, days: sql<number>`count(*)::int` }).from(t.attendance).where(and(inArray(t.attendance.employeeId, ids), gte(t.attendance.workDate, since))).groupBy(t.attendance.employeeId) : [],
    db.select().from(t.jobPostings).where(and(ownOrg(user, t.jobPostings.orgId), eq(t.jobPostings.status, 'open'))).orderBy(desc(t.jobPostings.createdAt)),
    orgId ? db.select({ id: t.users.id, name: t.users.name, email: t.users.email }).from(t.users).where(eq(t.users.orgId, orgId)) : [],
  ]);
  const cands = jobs.length ? await db.select().from(t.candidates).where(inArray(t.candidates.jobId, jobs.map((j) => j.id))).orderBy(t.candidates.createdAt) : [];
  const linked = new Set(emps.map((e) => e.userId).filter(Boolean));
  return { emps: emps.map((e) => ({ ...e, attendance30: att.find((a) => a.employeeId === e.id)?.days ?? 0 })), leave, advances, jobs: jobs.map((j) => ({ ...j, candidates: cands.filter((c) => c.jobId === j.id) })), unlinkedUsers: users.filter((u) => !linked.has(u.id)) };
}

export async function employeeDetail(user: SessionUser, id: string) {
  ensure(user, 'hr:read');
  const [e] = await db.select().from(t.employees).where(and(eq(t.employees.id, id), ownOrg(user, t.employees.orgId)));
  if (!e) return null;
  const [records, leave, advances, payslips, att, bal] = await Promise.all([
    db.select({ r: t.hrRecords, by: t.users.name }).from(t.hrRecords).leftJoin(t.users, eq(t.users.id, t.hrRecords.by)).where(eq(t.hrRecords.employeeId, id)).orderBy(desc(t.hrRecords.createdAt)),
    db.select().from(t.leaveRequests).where(eq(t.leaveRequests.employeeId, id)).orderBy(desc(t.leaveRequests.fromDate)).limit(10),
    db.select().from(t.salaryAdvances).where(eq(t.salaryAdvances.employeeId, id)).orderBy(desc(t.salaryAdvances.createdAt)).limit(10),
    db.select({ p: t.payslips, period: t.payrollRuns.period, status: t.payrollRuns.status }).from(t.payslips).innerJoin(t.payrollRuns, eq(t.payrollRuns.id, t.payslips.runId)).where(eq(t.payslips.employeeId, id)).orderBy(desc(t.payrollRuns.period)).limit(12),
    db.select().from(t.attendance).where(eq(t.attendance.employeeId, id)).orderBy(desc(t.attendance.workDate)).limit(14),
    leaveBalance(id),
  ]);
  return { e, records, leave, advances, payslips, att, bal };
}

export async function myHr(user: SessionUser) {
  ensure(user, 'self:hr');
  const e = await myEmployee(user);
  if (!e) return null;
  const [leave, advances, payslips, att, bal] = await Promise.all([
    db.select().from(t.leaveRequests).where(eq(t.leaveRequests.employeeId, e.id)).orderBy(desc(t.leaveRequests.fromDate)).limit(10),
    db.select().from(t.salaryAdvances).where(eq(t.salaryAdvances.employeeId, e.id)).orderBy(desc(t.salaryAdvances.createdAt)).limit(10),
    db.select({ p: t.payslips, period: t.payrollRuns.period }).from(t.payslips).innerJoin(t.payrollRuns, eq(t.payrollRuns.id, t.payslips.runId)).where(and(eq(t.payslips.employeeId, e.id), inArray(t.payrollRuns.status, ['approved', 'paid']))).orderBy(desc(t.payrollRuns.period)).limit(12),
    db.select().from(t.attendance).where(eq(t.attendance.employeeId, e.id)).orderBy(desc(t.attendance.workDate)).limit(14),
    leaveBalance(e.id),
  ]);
  const todayRow = att.find((a) => a.workDate === today());
  return { e, leave, advances, payslips, att, bal, todayRow };
}
