'use server';
import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { formAction } from '@/server/action';
import { UserError } from '@/server/errors';
import type { SessionUser } from '@/server/auth/session';
import { actingOrg, ACTING_COOKIE } from '@/server/env/acting';
import { assertOrgAccess } from '@/server/env/access';
import { archiveSite, archiveTarget, createMeter, createSite, createTarget, deleteEntry, entryInput, meterInput, recordEntry, rotateMeterKey, siteInput, targetInput } from '@/server/env/data';
import { attachEvidence, deleteEvidence, evidenceInput } from '@/server/env/evidence';
import { factorInput, resetFactor, setFactor } from '@/server/env/footprint';
import { addFinding, aspectInput, auditInput, closeFinding, closeFindingInput, completeAudit, completeAuditInput, createAspect, createAudit, createObjective, deleteAspect, findingInput, objectiveInput, objectiveStatusInput, setObjectiveStatus } from '@/server/env/ems';
import { activityInput, addActivity, addCheck, addHabitat, addObservation, checkInput, habitatInput, observationInput, setHabitatCondition } from '@/server/env/bio';
import { clientInput, createClient, createShareCode, endLink, redeemShareCode } from '@/server/env/consultancy';
import { setSchedule } from '@/server/env/reports';

const me = (u: SessionUser | null) => u!;
/** The organisation this person is working on: their own, or the client a consultant has opened. */
async function org(u: SessionUser | null): Promise<string> {
  const a = await actingOrg(me(u));
  if (!a) throw new UserError('Choose a client first.');
  return a.orgId;
}
const touch = () => { for (const p of ['/environment', '/environment/data', '/environment/targets', '/environment/evidence', '/footprint', '/biodiversity', '/ems', '/reports']) revalidatePath(p); };
const id = z.object({ id: z.string().uuid() });

// ------------------------------------------------------------------ sites, meters, entries
export const createSiteAction = formAction({ perm: 'env:write', schema: siteInput, async run(i, u) { const s = await createSite(me(u), await org(u), i); touch(); return { message: `${s.name} added.` }; } });
export const archiveSiteAction = formAction({ perm: 'env:write', schema: id, async run(i, u) { await archiveSite(me(u), await org(u), i.id); touch(); return { message: 'Site removed from the active list.' }; } });
export const createMeterAction = formAction({ perm: 'env:write', schema: meterInput, async run(i, u) { const r = await createMeter(me(u), await org(u), i); touch(); return { message: `Meter ${r.meter.code} added.`, data: r.key ? { key: r.key, code: r.meter.code } : undefined }; } });
export const rotateMeterKeyAction = formAction({ perm: 'env:write', schema: id, async run(i, u) { const r = await rotateMeterKey(me(u), await org(u), i.id); touch(); return { message: `New key created for ${r.meter.code}.`, data: { key: r.key, code: r.meter.code } }; } });
export const recordEntryAction = formAction({
  perm: 'env:write', schema: entryInput,
  async run(i, u) { const r = await recordEntry(me(u), await org(u), i); touch(); return { message: r.started ? 'Starting reading saved. Use will be counted from the next reading.' : 'Entry saved.' }; },
});
export const deleteEntryAction = formAction({ perm: 'env:write', schema: id, async run(i, u) { await deleteEntry(me(u), await org(u), i.id); touch(); return { message: 'Entry deleted.' }; } });

// ------------------------------------------------------------------ targets
export const createTargetAction = formAction({ perm: 'env:write', schema: targetInput, async run(i, u) { const g = await createTarget(me(u), await org(u), i); touch(); return { message: `Target set. The baseline is ${Math.round(g.baseline * 100) / 100}.` }; } });
export const archiveTargetAction = formAction({ perm: 'env:write', schema: id, async run(i, u) { await archiveTarget(me(u), await org(u), i.id); touch(); return { message: 'Target archived.' }; } });

// ------------------------------------------------------------------ evidence
export const attachEvidenceAction = formAction({
  perm: 'env:write', schema: evidenceInput,
  async run(i, u, fd) {
    const f = fd.get('file');
    if (!(f instanceof File) || !f.size) throw new UserError('Choose a file to attach.');
    await attachEvidence(me(u), await org(u), i, { name: f.name, type: f.type, size: f.size, bytes: Buffer.from(await f.arrayBuffer()) });
    touch();
    return { message: 'File attached.' };
  },
});
export const deleteEvidenceAction = formAction({ perm: 'env:write', schema: id, async run(i, u) { await deleteEvidence(me(u), await org(u), i.id); touch(); return { message: 'File deleted.' }; } });

// ------------------------------------------------------------------ footprint
export const setFactorAction = formAction({ perm: 'env:write', schema: factorInput, async run(i, u) { await setFactor(me(u), await org(u), i); touch(); return { message: 'Factor saved. Figures now use it.' }; } });
export const resetFactorAction = formAction({ perm: 'env:write', schema: z.object({ metric: z.string() }), async run(i, u) { await resetFactor(me(u), await org(u), i.metric); touch(); return { message: 'Back to the built-in starting value.' }; } });

// ------------------------------------------------------------------ management system
export const createAspectAction = formAction({ perm: 'env:write', schema: aspectInput, async run(i, u) { await createAspect(me(u), await org(u), i); touch(); return { message: 'Aspect added.' }; } });
export const deleteAspectAction = formAction({ perm: 'env:write', schema: id, async run(i, u) { await deleteAspect(me(u), await org(u), i.id); touch(); return { message: 'Aspect removed.' }; } });
export const createObjectiveAction = formAction({ perm: 'env:write', schema: objectiveInput, async run(i, u) { await createObjective(me(u), await org(u), i); touch(); return { message: 'Objective added.' }; } });
export const setObjectiveStatusAction = formAction({ perm: 'env:write', schema: objectiveStatusInput, async run(i, u) { await setObjectiveStatus(me(u), await org(u), i); touch(); return { message: 'Objective updated.' }; } });
export const createAuditAction = formAction({ perm: 'env:write', schema: auditInput, async run(i, u) { await createAudit(me(u), await org(u), i); touch(); return { message: 'Added to the programme.' }; } });
export const completeAuditAction = formAction({ perm: 'env:write', schema: completeAuditInput, async run(i, u) { await completeAudit(me(u), await org(u), i); touch(); return { message: 'Marked as done.' }; } });
export const addFindingAction = formAction({ perm: 'env:write', schema: findingInput, async run(i, u) { await addFinding(me(u), await org(u), i); touch(); return { message: 'Finding recorded.' }; } });
export const closeFindingAction = formAction({ perm: 'env:write', schema: closeFindingInput, async run(i, u) { await closeFinding(me(u), await org(u), i); touch(); return { message: 'Finding closed.' }; } });

// ------------------------------------------------------------------ biodiversity
export const addHabitatAction = formAction({ perm: 'env:write', schema: habitatInput, async run(i, u) { await addHabitat(me(u), await org(u), i); touch(); return { message: 'Area added.' }; } });
export const setHabitatConditionAction = formAction({ perm: 'env:write', schema: z.object({ id: z.string().uuid(), condition: z.string() }), async run(i, u) { await setHabitatCondition(me(u), await org(u), i.id, i.condition); touch(); return { message: 'Condition updated.' }; } });
export const addObservationAction = formAction({ perm: 'env:write', schema: observationInput, async run(i, u) { await addObservation(me(u), await org(u), i); touch(); return { message: 'Record saved.' }; } });
export const addActivityAction = formAction({ perm: 'env:write', schema: activityInput, async run(i, u) { await addActivity(me(u), await org(u), i); touch(); return { message: 'Activity recorded.' }; } });
export const addCheckAction = formAction({ perm: 'env:write', schema: checkInput, async run(i, u) { await addCheck(me(u), await org(u), i); touch(); return { message: 'Check saved.' }; } });

// ------------------------------------------------------------------ reports
export const setScheduleAction = formAction({
  perm: 'env:write', schema: z.object({ kind: z.string(), frequency: z.string(), active: z.string().optional() }),
  async run(i, u) { await setSchedule(me(u), await org(u), { kind: i.kind, frequency: i.frequency, active: i.active !== 'false' }); touch(); return { message: i.active === 'false' ? 'Schedule switched off.' : 'Schedule on. The report is made after each period ends.' }; },
});

// ------------------------------------------------------------------ consultancy
export const createClientAction = formAction({
  perm: 'consultancy:manage', schema: clientInput,
  async run(i, u) {
    const r = await createClient(me(u), i);
    revalidatePath('/consultancy');
    return { message: r.invite ? `Workspace created. An invitation was ${r.invite.email.status === 'sent' ? 'emailed' : 'prepared'} for the manager.` : 'Workspace created.' };
  },
});
export const redeemCodeAction = formAction({
  perm: 'consultancy:manage', schema: z.object({ code: z.string().min(4, 'Enter the code the client gave you.') }),
  async run(i, u) { const r = await redeemShareCode(me(u), i.code); revalidatePath('/consultancy'); return { message: r.already ? `You are already linked to ${r.name}.` : `Linked to ${r.name}.` }; },
});
export const createShareCodeAction = formAction({
  perm: 'consultancy:share', schema: z.object({ _: z.string().optional() }),
  async run(_i, u) { const r = await createShareCode(me(u), await org(u)); revalidatePath('/environment/access'); return { message: 'Code created.', data: { key: r.code, code: 'sharing' } }; },
});
export const endLinkAction = formAction({ perm: 'env:read', schema: id, async run(i, u) { await endLink(me(u), i.id); revalidatePath('/consultancy'); revalidatePath('/environment/access'); return { message: 'Access ended.' }; } });

/** Open a client's workspace: the choice is checked now and again on every request. */
export const openClientAction = formAction({
  perm: 'consultancy:manage', schema: z.object({ orgId: z.string().uuid() }),
  async run(i, u) {
    await assertOrgAccess(me(u), i.orgId);
    (await cookies()).set(ACTING_COOKIE, i.orgId, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 12 * 3600, secure: process.env.NODE_ENV === 'production' && !(process.env.APP_URL ?? '').startsWith('http://') });
    redirect('/environment');
  },
});
export const closeClientAction = formAction({
  perm: 'consultancy:manage', schema: z.object({ _: z.string().optional() }),
  async run() { (await cookies()).delete(ACTING_COOKIE); redirect('/consultancy'); },
});
