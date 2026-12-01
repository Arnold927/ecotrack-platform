import { getUser } from '@/server/auth/session';
import { loadEvidence } from '@/server/env/evidence';
import { PermissionError } from '@/server/auth/guard';
import { audit } from '@/server/audit';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** A stored evidence file. Access follows the organisation it belongs to, so a consultant can open a linked client's files and nobody else's. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await getUser();
  if (!u) return new Response('Sign in first.', { status: 401 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new Response('Not found', { status: 404 });
  let f;
  try { f = await loadEvidence(u, id); } catch (e) { if (e instanceof PermissionError) return new Response('Forbidden', { status: 403 }); throw e; }
  if (!f) return new Response('Not found', { status: 404 });
  await audit({ orgId: f.orgId, userId: u.id, action: 'evidence.downloaded', entity: 'evidence', entityId: f.id, detail: { filename: f.filename } });
  const safeName = f.filename.replace(/[^\w.\- ]/g, '_');
  return new Response(new Uint8Array(f.content), { headers: {
    'content-type': f.mime, 'content-length': String(f.size), 'content-disposition': `attachment; filename="${safeName}"`,
    'x-content-type-options': 'nosniff', 'cache-control': 'private, no-store', 'x-evidence-sha256': f.sha256,
  } });
}
