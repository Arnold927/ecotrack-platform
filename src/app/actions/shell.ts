'use server';
import { revalidatePath } from 'next/cache';
import { and, eq, isNull } from 'drizzle-orm';
import { db, t } from '@/db';
import { getUser } from '@/server/auth/session';

export async function markAllReadAction() {
  const u = await getUser();
  if (!u) return;
  await db.update(t.notifications).set({ readAt: new Date() }).where(and(eq(t.notifications.userId, u.id), isNull(t.notifications.readAt)));
  revalidatePath('/', 'layout');
}
