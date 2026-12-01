import { getUser } from '@/server/auth/session';
import { can } from '@/server/rbac';
import { importTemplate } from '@/server/env/import';

export const dynamic = 'force-dynamic';

/** The CSV layout for loading past bills and readings. */
export async function GET() {
  const u = await getUser();
  if (!u) return new Response('Sign in to download the template.', { status: 401 });
  if (!can(u.role, 'env:write')) return new Response('Forbidden', { status: 403 });
  return new Response('﻿' + importTemplate(), { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="ecoimpact-past-bills-template.csv"', 'cache-control': 'private, no-store' } });
}
