import { ZodError } from 'zod';
import { getUser } from '@/server/auth/session';
import { recordCollection } from '@/server/chain/collections';
import { PermissionError } from '@/server/auth/guard';
import { UserError } from '@/server/action';

export const dynamic = 'force-dynamic';

/** Offline sync endpoint. Safe to call repeatedly with the same clientRef. */
export async function POST(req: Request) {
  const user = await getUser();
  if (!user) return Response.json({ error: 'Signed out. Sign in again to finish syncing.' }, { status: 401 });
  let body: unknown;
  try { body = await req.json(); } catch { return Response.json({ error: 'Invalid request.' }, { status: 400 }); }
  try {
    const { row, duplicate } = await recordCollection(user, body as never);
    return Response.json({ ok: true, id: row.id, code: row.code, tagToken: row.tagToken, duplicate });
  } catch (e) {
    if (e instanceof ZodError) return Response.json({ error: e.issues.map((i) => i.message).join(' ') }, { status: 400 });
    if (e instanceof PermissionError) return Response.json({ error: e.message }, { status: 403 });
    if (e instanceof UserError) return Response.json({ error: e.message }, { status: 422 });
    console.error('[sync]', e);
    return Response.json({ error: 'Server error. It will retry.' }, { status: 500 });
  }
}
