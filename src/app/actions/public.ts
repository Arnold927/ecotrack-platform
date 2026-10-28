'use server';
import { revalidatePath } from 'next/cache';
import { formAction } from '@/server/action';
import { accessInput, requestStatusInput, setRequestStatus, submitAccessRequest } from '@/server/access';
import type { SessionUser } from '@/server/auth/session';

export const requestAccessAction = formAction({ public: true, schema: accessInput, async run(i) { await submitAccessRequest(i); return { message: 'Thank you. We will email you within two working days.' }; } });
export const setRequestStatusAction = formAction({ perm: 'platform:manage', schema: requestStatusInput, async run(i, u) { await setRequestStatus(u as SessionUser, i); revalidatePath('/admin/requests'); return { message: 'Updated.' }; } });
