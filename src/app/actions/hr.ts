'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { formAction } from '@/server/action';
import type { SessionUser } from '@/server/auth/session';
import { addCandidate, addHrRecord, advanceInput, candidateInput, clock, closeJob, createEmployee, decideAdvance, decideLeave, employeeInput, hrRecordInput, jobInput, leaveInput, moveCandidate, postJob, requestAdvance, requestLeave, STAGES, updateEmployee } from '@/server/hr/people';
import { approveRun, createRun, deleteDraft, markRunPaid, payRunInput, runInput } from '@/server/hr/payroll';
import { assetInput, createAsset, updateAsset } from '@/server/business/inventory';

const me = (u: SessionUser | null) => u!;
const hr = () => { revalidatePath('/hr'); revalidatePath('/hr/me'); revalidatePath('/hr/payroll'); };

export const createEmployeeAction = formAction({ perm: 'hr:write', schema: employeeInput, async run(i, u) { await createEmployee(me(u), i); hr(); return { message: 'Employee added.' }; } });
export const updateEmployeeAction = formAction({ perm: 'hr:write', schema: employeeInput.extend({ id: z.string().uuid(), status: z.enum(['active', 'on_leave', 'exited']) }), async run(i, u) { await updateEmployee(me(u), i.id, i); hr(); revalidatePath(`/hr/${i.id}`); return { message: 'Employee saved.' }; } });
export const clockAction = formAction({ perm: 'self:hr', schema: z.object({ dir: z.enum(['in', 'out']), lat: z.coerce.number().optional(), lon: z.coerce.number().optional() }), async run(i, u) { await clock(me(u), i.dir, i.lat != null && i.lon != null ? { lat: i.lat, lon: i.lon } : undefined); hr(); return { message: i.dir === 'in' ? 'Clocked in.' : 'Clocked out. See you tomorrow.' }; } });
export const requestLeaveAction = formAction({ perm: 'self:hr', schema: leaveInput, async run(i, u) { await requestLeave(me(u), i); hr(); return { message: 'Leave request sent.' }; } });
export const decideLeaveAction = formAction({ perm: 'hr:write', schema: z.object({ id: z.string().uuid(), decision: z.enum(['approved', 'declined']) }), async run(i, u) { await decideLeave(me(u), i.id, i.decision); hr(); return { message: `Leave ${i.decision}.` }; } });
export const requestAdvanceAction = formAction({ perm: 'self:hr', schema: advanceInput, async run(i, u) { await requestAdvance(me(u), i); hr(); return { message: 'Advance request sent.' }; } });
export const decideAdvanceAction = formAction({ perm: 'hr:write', schema: z.object({ id: z.string().uuid(), decision: z.enum(['approved', 'declined']) }), async run(i, u) { await decideAdvance(me(u), i.id, i.decision); hr(); revalidatePath('/finance'); return { message: i.decision === 'approved' ? 'Approved. It will be deducted from the next payroll.' : 'Declined.' }; } });
export const addHrRecordAction = formAction({ perm: 'hr:write', schema: hrRecordInput, async run(i, u) { await addHrRecord(me(u), i); revalidatePath(`/hr/${i.employeeId}`); return { message: 'Record added.' }; } });
export const postJobAction = formAction({ perm: 'hr:write', schema: jobInput, async run(i, u) { await postJob(me(u), i); hr(); return { message: 'Job posted.' }; } });
export const closeJobAction = formAction({ perm: 'hr:write', schema: z.object({ id: z.string().uuid() }), async run(i, u) { await closeJob(me(u), i.id); hr(); return { message: 'Job closed.' }; } });
export const addCandidateAction = formAction({ perm: 'hr:write', schema: candidateInput, async run(i, u) { await addCandidate(me(u), i); hr(); return { message: 'Candidate added.' }; } });
export const moveCandidateAction = formAction({ perm: 'hr:write', schema: z.object({ id: z.string().uuid(), stage: z.enum(STAGES) }), async run(i, u) { await moveCandidate(me(u), i.id, i.stage); hr(); return { message: `Moved to ${i.stage}.` }; } });

export const createRunAction = formAction({ perm: 'hr:write', schema: runInput, async run(i, u) { await createRun(me(u), i); hr(); return { message: `Payroll for ${i.period} prepared. Review it before approving.` }; } });
export const discardRunAction = formAction({ perm: 'hr:write', schema: z.object({ runId: z.string().uuid() }), async run(i, u) { await deleteDraft(me(u), i.runId); hr(); return { message: 'Draft discarded.' }; } });
export const approveRunAction = formAction({ perm: 'finance:approve', schema: z.object({ runId: z.string().uuid() }), async run(i, u) { await approveRun(me(u), i.runId); hr(); revalidatePath(`/hr/payroll/${i.runId}`); revalidatePath('/finance'); return { message: 'Payroll approved and posted to the books.' }; } });
export const payRunAction = formAction({ perm: 'finance:write', schema: payRunInput, async run(i, u) { await markRunPaid(me(u), i); hr(); revalidatePath(`/hr/payroll/${i.runId}`); revalidatePath('/finance'); return { message: 'Salaries marked as paid.' }; } });

export const createAssetAction = formAction({ perm: 'inventory:manage', schema: assetInput, async run(i, u) { await createAsset(me(u), i); revalidatePath('/inventory'); return { message: 'Item added.' }; } });
export const updateAssetAction = formAction({ perm: 'inventory:manage', schema: assetInput.extend({ id: z.string().uuid() }), async run(i, u) { await updateAsset(me(u), i.id, i); revalidatePath('/inventory'); return { message: 'Item saved.' }; } });
