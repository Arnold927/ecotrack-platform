import { NextResponse, type NextRequest } from 'next/server';
import { getUser } from '@/server/auth/session';
import { can } from '@/server/rbac';
import { EXPORTS } from '@/server/lists';
import { audit } from '@/server/audit';

export const dynamic = 'force-dynamic';

/** A cell that starts with = + - @ would be run as a formula by Excel, so it is prefixed to stay plain text. */
const cell = (v: unknown) => {
  let s = v == null ? '' : v instanceof Date ? v.toISOString() : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};

/** CSV of exactly the rows the list shows for the same search, filters and sort, within the caller's own scope. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ kind: string }> }) {
  const { kind } = await ctx.params;
  const user = await getUser();
  if (!user) return NextResponse.json({ error: 'Sign in to export.' }, { status: 401 });
  const src = Object.hasOwn(EXPORTS, kind) ? EXPORTS[kind] : null;
  if (!src) return NextResponse.json({ error: 'Unknown export.' }, { status: 404 });
  if (!can(user.role, src.perm)) return NextResponse.json({ error: 'You do not have access to this export.' }, { status: 403 });

  const sp = Object.fromEntries(req.nextUrl.searchParams.entries());
  const { rows } = await src.run(user, sp, { all: true });
  const body = '﻿' + [src.columns.map((c) => cell(c.header)).join(','), ...rows.map((r) => src.columns.map((c) => cell(r[c.key])).join(','))].join('\r\n');
  await audit({ orgId: user.orgId, userId: user.id, action: 'export.csv', entity: kind, detail: { rows: rows.length } }).catch(() => undefined);
  return new NextResponse(body, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="ecoimpact-${kind}-${new Date().toISOString().slice(0, 10)}.csv"`,
      'cache-control': 'private, no-store',
    },
  });
}
