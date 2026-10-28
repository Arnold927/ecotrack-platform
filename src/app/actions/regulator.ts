'use server';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { formAction } from '@/server/action';
import type { SessionUser } from '@/server/auth/session';
import { applyForLicense, applyInput, decideApplication, decideInput } from '@/server/regulator/licensing';
import { completeInspection, completeInput, scheduleInspection, scheduleInput } from '@/server/regulator/inspections';
import { advanceCase, advanceInput, caseInput, openCase, respondToCase } from '@/server/regulator/enforcement';
import { addLog, logInput, readingInput, recordReading } from '@/server/regulator/landfill';
import { contractorUpdate, giveFeedback, reportInput, submitReport, triageInput, triageReport } from '@/server/regulator/citizen';
import { contractInput, createContract } from '@/server/regulator/municipal';

const me = (u: SessionUser | null) => u!;

export const applyLicenseAction = formAction({
  perm: 'licensing:apply', schema: applyInput,
  async run(i, u) { const a = await applyForLicense(me(u), i); revalidatePath('/licensing'); redirect(`/licensing/${a.id}`); },
});
export const decideApplicationAction = formAction({
  perm: 'licensing:decide', schema: decideInput,
  async run(i, u) { const r = await decideApplication(me(u), i); revalidatePath('/licensing'); revalidatePath(`/licensing/${i.applicationId}`); return { message: r.status === 'approved' ? 'Approved. The licence is issued and the fee invoiced.' : r.status === 'rejected' ? 'Application rejected.' : 'Sent back for more information.' }; },
});

export const scheduleInspectionAction = formAction({
  perm: 'inspections:manage', schema: scheduleInput,
  async run(i, u) { await scheduleInspection(me(u), i); revalidatePath('/inspections'); return { message: 'Inspection scheduled. The organisation has been told.' }; },
});
export const completeInspectionAction = formAction({
  perm: 'inspections:manage', schema: completeInput,
  async run(i, u, fd) {
    const checks: Record<string, boolean> = {};
    for (const [k, v] of fd.entries()) if (k.startsWith('check:')) checks[k.slice(6)] = v === 'on' || v === 'true';
    const r = await completeInspection(me(u), { ...i, openCase: fd.get('openCase') !== 'false', checks });
    revalidatePath('/inspections'); revalidatePath('/enforcement');
    return { message: r.result === 'pass' ? 'Inspection recorded: pass.' : r.caseId ? `Inspection recorded: ${r.result}. An enforcement case has been opened.` : `Inspection recorded: ${r.result}.` };
  },
});

export const openCaseAction = formAction({
  perm: 'enforcement:manage', schema: caseInput,
  async run(i, u) { await openCase(me(u), i); revalidatePath('/enforcement'); return { message: 'Case opened and the organisation has been notified.' }; },
});
export const advanceCaseAction = formAction({
  perm: 'enforcement:manage', schema: advanceInput,
  async run(i, u) { await advanceCase(me(u), i); revalidatePath('/enforcement'); return { message: 'Case updated.' }; },
});
export const respondCaseAction = formAction({
  perm: 'compliance:read', schema: z.object({ caseId: z.string().uuid(), note: z.string().min(5, 'Write a short reply.') }),
  async run(i, u) { await respondToCase(me(u), i.caseId, i.note); revalidatePath('/compliance'); return { message: 'Your reply has been added to the case.' }; },
});

export const recordReadingAction = formAction({
  perm: 'landfill:write', schema: readingInput,
  async run(i, u) { const r = await recordReading(me(u), i); revalidatePath('/landfill'); return { message: r.breach ? 'Reading saved. It is over the limit and the regulator has been told.' : 'Reading saved.' }; },
});
export const addLogAction = formAction({
  perm: 'landfill:write', schema: logInput,
  async run(i, u) { await addLog(me(u), i); revalidatePath('/landfill'); return { message: 'Log entry added.' }; },
});

export const submitReportAction = formAction({
  perm: 'citizen:report', schema: reportInput,
  async run(i, u) { const r = await submitReport(me(u), i); revalidatePath('/community'); revalidatePath('/citizen-reports'); return { message: `Report ${r.code} sent. You can follow it on your home screen.`, data: { code: r.code } }; },
});
export const triageReportAction = formAction({
  perm: 'citizen:triage', schema: triageInput,
  async run(i, u) { await triageReport(me(u), i); revalidatePath('/citizen-reports'); revalidatePath(`/citizen-reports/${i.reportId}`); return { message: 'Report updated. The reporter has been told.' }; },
});
export const contractorUpdateAction = formAction({
  perm: 'compliance:read', schema: z.object({ reportId: z.string().uuid(), status: z.enum(['in_progress', 'resolved']), note: z.string().max(300).optional() }),
  async run(i, u) { await contractorUpdate(me(u), i.reportId, i.status, i.note); revalidatePath('/compliance'); revalidatePath(`/citizen-reports/${i.reportId}`); return { message: 'Job updated.' }; },
});
export const feedbackAction = formAction({
  perm: 'citizen:report', schema: z.object({ reportId: z.string().uuid(), rating: z.coerce.number().int().min(1).max(5), note: z.string().max(300).optional() }),
  async run(i, u) { await giveFeedback(me(u), i.reportId, i.rating, i.note); revalidatePath('/community'); return { message: 'Thanks for the feedback.' }; },
});

export const createContractAction = formAction({
  perm: 'municipal:manage', schema: contractInput,
  async run(i, u) { await createContract(me(u), i); revalidatePath('/municipal'); return { message: 'Contract recorded.' }; },
});

import { completeComplianceTask, createComplianceTask, registerForTraining, taskInput } from '@/server/regulator/compliance';
export const createTaskAction = formAction({
  perm: 'compliance:read', schema: taskInput,
  async run(i, u) { await createComplianceTask(me(u), i); revalidatePath('/compliance'); return { message: 'Obligation added to your calendar.' }; },
});
export const completeTaskAction = formAction({
  perm: 'compliance:read', schema: z.object({ taskId: z.string().uuid() }),
  async run(i, u) { await completeComplianceTask(me(u), i.taskId); revalidatePath('/compliance'); return { message: 'Marked as done.' }; },
});
export const registerTrainingAction = formAction({
  schema: z.object({ eventId: z.string().uuid() }),
  async run(i, u) { await registerForTraining(me(u), i.eventId); revalidatePath('/compliance'); return { message: 'You are registered.' }; },
});
