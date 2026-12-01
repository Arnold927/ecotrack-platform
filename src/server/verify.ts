import 'server-only';
import { asc, eq } from 'drizzle-orm';
import { db, t } from '@/db';
import { checkManifest } from '@/domain/manifest';
import { manifestRibbon, collectionRibbon } from './chain/view';
import { sha256, stableStringify } from './crypto';
import { LICENSE_TYPES } from '@/domain/regulation';
import { assuranceOf } from '@/domain/assurance';

export type VerifyResult =
  | { kind: 'manifest'; data: Awaited<ReturnType<typeof loadManifest>> }
  | { kind: 'batch'; data: Awaited<ReturnType<typeof loadBatch>> }
  | { kind: 'tag'; data: Awaited<ReturnType<typeof loadTag>> }
  | { kind: 'licence'; data: Awaited<ReturnType<typeof loadLicence>> }
  | { kind: 'report'; data: Awaited<ReturnType<typeof loadReport>> }
  | { kind: 'invoice'; data: Awaited<ReturnType<typeof loadInvoice>> };

/** Resolve a public token to what it proves. Returns only what is safe to show anyone holding the link. */
export async function resolveToken(token: string): Promise<VerifyResult | null> {
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(token)) return null;
  if (/^T[A-HJKMNP-TV-Z2-9]{9}$/.test(token)) { const d = await loadTag(token); return d ? { kind: 'tag', data: d } : null; }
  const m = await loadManifest(token); if (m) return { kind: 'manifest', data: m };
  const b = await loadBatch(token); if (b) return { kind: 'batch', data: b };
  const l = await loadLicence(token); if (l) return { kind: 'licence', data: l };
  const r = await loadReport(token); if (r) return { kind: 'report', data: r };
  const i = await loadInvoice(token); if (i) return { kind: 'invoice', data: i };
  return null;
}

async function loadManifest(token: string) {
  const [row] = await db.select({ m: t.manifests, facility: t.facilities.name, ftype: t.facilities.type, carrier: t.organizations.name })
    .from(t.manifests).innerJoin(t.facilities, eq(t.facilities.id, t.manifests.destinationFacilityId)).innerJoin(t.organizations, eq(t.organizations.id, t.manifests.orgId))
    .where(eq(t.manifests.verifyToken, token)).limit(1);
  if (!row) return null;
  const [cols, batches] = await Promise.all([
    db.select({ code: t.collections.code, weightKg: t.collections.weightKg }).from(t.collections).where(eq(t.collections.manifestId, row.m.id)).orderBy(asc(t.collections.collectedAt)),
    db.select().from(t.processingBatches).where(eq(t.processingBatches.manifestId, row.m.id)),
  ]);
  const integrity = checkManifest(row.m, cols.map((c) => c.code));
  return {
    code: row.m.code, status: row.m.status, stream: row.m.stream, declaredKg: row.m.declaredKg, receivedKg: row.m.receivedKg, carrier: row.carrier, facility: row.facility,
    dispatchedAt: row.m.dispatchedAt, deliveredAt: row.m.deliveredAt, verifiedAt: row.m.verifiedAt, pickups: cols.length,
    carrierSigner: row.m.carrierSignature ? row.carrier : null, disposerSigner: row.m.disposerSignature ? row.facility : null,
    carrierHash: row.m.carrierSignature?.hash ?? null, disposerHash: row.m.disposerSignature?.hash ?? null, contentHash: row.m.contentHash,
    integrity, batches: batches.map((b) => ({ code: b.code, outputKg: b.outputKg, status: b.status, verifyToken: b.verifyToken })),
    ribbon: manifestRibbon(row.m, { count: cols.length, kg: cols.reduce((a, c) => a + c.weightKg, 0) }, batches, row.ftype === 'landfill'),
  };
}

async function loadBatch(token: string) {
  const [row] = await db.select({ b: t.processingBatches, facility: t.facilities.name, org: t.organizations.name }).from(t.processingBatches)
    .innerJoin(t.facilities, eq(t.facilities.id, t.processingBatches.facilityId)).innerJoin(t.organizations, eq(t.organizations.id, t.processingBatches.orgId))
    .where(eq(t.processingBatches.verifyToken, token)).limit(1);
  if (!row) return null;
  const b = row.b;
  const [credit] = await db.select({ serial: t.recoveryCredits.serial, tonnes: t.recoveryCredits.tonnes, status: t.recoveryCredits.status }).from(t.recoveryCredits).where(eq(t.recoveryCredits.batchId, b.id));
  const [verifier] = b.verifiedBy ? await db.select({ org: t.organizations.name }).from(t.users).leftJoin(t.organizations, eq(t.organizations.id, t.users.orgId)).where(eq(t.users.id, b.verifiedBy)) : [];
  return {
    code: b.code, status: b.status, stream: b.stream, material: b.material, method: b.method, facility: row.facility, processor: row.org, receivedKg: b.receivedKg, outputKg: b.outputKg, residueKg: b.residueKg,
    diversionRate: b.diversionRate, co2eAvoidedKg: b.co2eAvoidedKg, ecoGrade: b.ecoGrade, processedAt: b.processedAt, verifiedAt: b.verifiedAt, verifiedByOrg: verifier?.org ?? null, credit: credit ?? null,
  };
}

async function loadTag(token: string) {
  const [row] = await db.select({ c: t.collections, org: t.organizations.name }).from(t.collections).innerJoin(t.organizations, eq(t.organizations.id, t.collections.orgId)).where(eq(t.collections.tagToken, token)).limit(1);
  if (!row) return null;
  const [m] = row.c.manifestId ? await db.select().from(t.manifests).where(eq(t.manifests.id, row.c.manifestId)) : [];
  const batches = row.c.manifestId ? await db.select().from(t.processingBatches).where(eq(t.processingBatches.manifestId, row.c.manifestId)) : [];
  return {
    code: row.c.code, stream: row.c.stream, weightKg: row.c.weightKg, collectedAt: row.c.collectedAt, operator: row.org, status: row.c.status,
    manifestCode: m?.code ?? null, manifestToken: m?.verifyToken ?? null, ribbon: collectionRibbon(row.c, m ?? null, batches),
  };
}

async function loadLicence(token: string) {
  const [row] = await db.select({ l: t.licenses, org: t.organizations.name }).from(t.licenses).innerJoin(t.organizations, eq(t.organizations.id, t.licenses.orgId)).where(eq(t.licenses.verifyToken, token)).limit(1);
  if (!row) return null;
  const today = new Date().toISOString().slice(0, 10);
  const status = row.l.status !== 'active' ? row.l.status : row.l.expiresAt < today ? 'expired' : 'active';
  return { number: row.l.number, type: LICENSE_TYPES[row.l.licenseType as keyof typeof LICENSE_TYPES]?.label ?? row.l.licenseType, holder: row.org, issuedAt: row.l.issuedAt, expiresAt: row.l.expiresAt, status };
}

/** A saved report's fingerprint covers what it says, so a changed copy no longer matches. */
export const reportHash = (r: { kind: string; title: string; params: unknown; summary: unknown }) => sha256(stableStringify({ kind: r.kind, title: r.title, params: r.params, summary: r.summary }));

async function loadReport(token: string) {
  const [row] = await db.select({ r: t.savedReports, org: t.organizations.name }).from(t.savedReports).innerJoin(t.organizations, eq(t.organizations.id, t.savedReports.orgId)).where(eq(t.savedReports.verifyToken, token)).limit(1);
  if (!row) return null;
  const ev = await db.select().from(t.reportSignoffs).where(eq(t.reportSignoffs.reportId, row.r.id)).orderBy(asc(t.reportSignoffs.createdAt));
  const state = assuranceOf(ev);
  const who = (stage: string, decision: string) => { const e = ev.find((x) => x.stage === stage && x.decision === decision); return e ? { by: e.signerName, org: e.signerOrg, at: e.createdAt } : null; };
  // The reasons a verifier gives stay with the organisation; the public page shows only who signed and when.
  return { title: row.r.title, kind: row.r.kind, org: row.org, createdAt: row.r.createdAt, summary: row.r.summary as Record<string, unknown>, intact: reportHash(row.r) === row.r.contentHash, hash: row.r.contentHash, assurance: { state, approved: who('approved', 'signed'), verified: state === 'verified' ? who('verified', 'signed') : null, returned: state === 'returned' ? who('verified', 'rejected') : null } };
}

async function loadInvoice(token: string) {
  const [row] = await db.select({ i: t.invoices, org: t.organizations.name }).from(t.invoices).innerJoin(t.organizations, eq(t.organizations.id, t.invoices.orgId)).where(eq(t.invoices.verifyToken, token)).limit(1);
  if (!row || ['draft', 'discarded'].includes(row.i.status)) return null;
  const today = new Date().toISOString().slice(0, 10);
  const status = ['sent', 'partially_paid'].includes(row.i.status) && row.i.dueDate < today ? 'overdue' : row.i.status;
  return { number: row.i.number, issuer: row.org, billTo: row.i.billToName, issueDate: row.i.issueDate, dueDate: row.i.dueDate, total: row.i.total, paid: row.i.amountPaid, status };
}
