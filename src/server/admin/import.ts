import 'server-only';
import { eq } from 'drizzle-orm';
import Papa from 'papaparse';
import { z } from 'zod';
import { db, t } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import type { SessionUser } from '../auth/session';
import { ensure } from '../auth/guard';
import { ownOrg } from '../scope';
import { SEGMENTS } from '../business/clients';
import { verifyToken } from '@/domain/codes';
import { CATEGORIES } from '../business/inventory';

export const IMPORT_KINDS = {
  clients: { label: 'Clients', columns: ['name', 'segment', 'plan', 'location', 'contact_name', 'contact_phone', 'contact_email', 'lat', 'lon'], sample: 'name,segment,plan,location,contact_name,contact_phone,contact_email,lat,lon\nSunrise Apartments,residential,,Kasarani,Jane Mwende,0712345678,jane@sunrise.example,-1.2201,36.8990\n' },
  inventory: { label: 'Inventory items', columns: ['name', 'category', 'quantity', 'model', 'serial', 'location', 'condition'], sample: 'name,category,quantity,model,serial,location,condition\nSafety helmets,Protective gear,12,,,Kasarani depot,good\n' },
} as const;
export type ImportKind = keyof typeof IMPORT_KINDS;

export const importInput = z.object({ kind: z.enum(['clients', 'inventory']), filename: z.string().max(120).default('pasted.csv'), csv: z.string().min(5, 'Paste or choose a CSV file.').max(2_000_000) });

const blank = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : typeof v === 'string' ? v.trim() : v);
const clientRow = z.object({ name: z.string().min(2, 'name is required'), segment: z.preprocess((v) => (blank(v) ?? 'commercial'), z.enum(SEGMENTS, { message: `segment must be one of ${SEGMENTS.join(', ')}` })), plan: z.preprocess(blank, z.string().optional()), location: z.preprocess(blank, z.string().max(160).optional()), contact_name: z.preprocess(blank, z.string().max(100).optional()), contact_phone: z.preprocess(blank, z.string().max(30).optional()), contact_email: z.preprocess(blank, z.string().email('contact_email is not an email address').optional()), lat: z.preprocess(blank, z.coerce.number().min(-90).max(90).optional()), lon: z.preprocess(blank, z.coerce.number().min(-180).max(180).optional()) });
const itemRow = z.object({ name: z.string().min(2, 'name is required'), category: z.preprocess((v) => blank(v) ?? 'Equipment', z.string().refine((c) => (CATEGORIES as readonly string[]).includes(c), { message: `category must be one of ${CATEGORIES.join(', ')}` })), quantity: z.preprocess(blank, z.coerce.number().int().min(0).default(1)), model: z.preprocess(blank, z.string().optional()), serial: z.preprocess(blank, z.string().optional()), location: z.preprocess(blank, z.string().optional()), condition: z.preprocess((v) => blank(v) ?? 'good', z.enum(['good', 'fair', 'poor'], { message: 'condition must be good, fair or poor' })) });

/** Imports valid rows and reports the rest by row number. Nothing is half-imported within a row. */
export async function runImport(user: SessionUser, raw: z.input<typeof importInput>) {
  ensure(user, 'import:run');
  const i = importInput.parse(raw);
  if (!user.orgId) throw new UserError('Import from an organisation account.');
  const orgId = user.orgId;
  const parsed = Papa.parse<Record<string, string>>(i.csv.trim(), { header: true, skipEmptyLines: 'greedy', transformHeader: (h) => h.trim().toLowerCase().replace(/\s+/g, '_') });
  const cols = parsed.meta.fields ?? [];
  const need = i.kind === 'clients' ? ['name'] : ['name'];
  const missing = need.filter((c) => !cols.includes(c));
  if (missing.length) throw new UserError(`The file needs a "${missing[0]}" column. Download the template to see the layout.`);
  if (parsed.data.length > 2000) throw new UserError('Import at most 2,000 rows at a time.');
  const errors: { row: number; message: string }[] = [];
  let ok = 0;
  const plans = i.kind === 'clients' ? await db.select().from(t.servicePlans).where(eq(t.servicePlans.orgId, orgId)) : [];
  const existing = i.kind === 'clients' ? new Set((await db.select({ n: t.clients.name }).from(t.clients).where(eq(t.clients.orgId, orgId))).map((c) => c.n.toLowerCase())) : new Set<string>();
  for (const [idx, r] of parsed.data.entries()) {
    const rowNo = idx + 2; // header is row 1
    try {
      if (i.kind === 'clients') {
        const v = clientRow.parse(r);
        if (existing.has(v.name.toLowerCase())) throw new Error(`${v.name} already exists`);
        const plan = v.plan ? plans.find((p) => p.name.toLowerCase() === v.plan!.toLowerCase()) : undefined;
        if (v.plan && !plan) throw new Error(`plan "${v.plan}" was not found`);
        await db.insert(t.clients).values({ orgId, name: v.name, segment: v.segment, planId: plan?.id ?? null, location: v.location ?? null, contactName: v.contact_name ?? null, contactPhone: v.contact_phone ?? null, contactEmail: v.contact_email ?? null, lat: v.lat ?? null, lon: v.lon ?? null });
        existing.add(v.name.toLowerCase());
      } else {
        const v = itemRow.parse(r);
        await db.insert(t.assets).values({ orgId, name: v.name, category: v.category, quantity: v.quantity, model: v.model ?? null, serial: v.serial ?? null, location: v.location ?? null, condition: v.condition, qrToken: verifyToken() });
      }
      ok++;
    } catch (e) {
      errors.push({ row: rowNo, message: e instanceof z.ZodError ? e.issues.map((x) => x.message).join('; ') : e instanceof Error ? e.message : 'Could not import this row.' });
    }
  }
  const [job] = await db.insert(t.importJobs).values({ orgId, kind: i.kind, filename: i.filename, rowsTotal: parsed.data.length, rowsOk: ok, rowsFailed: errors.length, errors: errors.slice(0, 50), createdBy: user.id }).returning();
  await audit({ orgId, userId: user.id, action: 'import.run', entity: 'import', entityId: job.id, detail: { kind: i.kind, ok, failed: errors.length } });
  return { ok, failed: errors.length, errors: errors.slice(0, 50), total: parsed.data.length };
}

export async function recentImports(user: SessionUser) {
  ensure(user, 'import:run');
  const rows = await db.select().from(t.importJobs).where(ownOrg(user, t.importJobs.orgId)).orderBy(t.importJobs.createdAt).limit(20);
  return rows.reverse();
}
