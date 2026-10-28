import 'server-only';
import { db, t, type Db, type Tx } from '@/db';

/** In-app notification to every user in an organisation, or to one user. */
export async function notify(n: { orgId?: string | null; userId?: string | null; title: string; body?: string; href?: string; kind?: string }, tx: Tx | Db = db) {
  if (!n.orgId && !n.userId) return;
  await tx.insert(t.notifications).values({ orgId: n.orgId ?? null, userId: n.userId ?? null, title: n.title, body: n.body ?? null, href: n.href ?? null, kind: n.kind ?? 'info' });
}
