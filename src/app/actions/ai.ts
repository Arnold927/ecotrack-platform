'use server';
import { z } from 'zod';
import { formAction } from '@/server/action';
import { adviseOnIssue, adviseOnCarbon, adviseOnOutlook, carbonInput } from '@/server/ai/features';
import type { SessionUser } from '@/server/auth/session';

const me = (u: SessionUser | null) => u!;

export const adviseIssueAction = formAction({ perm: 'ai:use', schema: z.object({ source: z.enum(['citizen_report', 'inspection']), id: z.string().uuid() }), async run(i, u) {
  const a = await adviseOnIssue(me(u), i.source, i.id);
  return { message: 'Advice ready.', data: { kind: 'issue', ...a } };
} });

export const adviseCarbonAction = formAction({ perm: 'ai:use', schema: carbonInput, async run(i, u) {
  const a = await adviseOnCarbon(me(u), i);
  return { message: 'Estimate ready.', data: { kind: 'carbon', ...a } };
} });

export const adviseOutlookAction = formAction({ perm: 'ai:use', schema: z.object({}), async run(_i, u) {
  const a = await adviseOnOutlook(me(u));
  return { message: 'Outlook ready.', data: { kind: 'outlook', ...a } };
} });
