import 'server-only';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, t } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import type { SessionUser } from '../auth/session';
import { ensure } from '../auth/guard';
import { createHash } from 'node:crypto';
import { assertOrgAccess } from './access';

export const MAX_EVIDENCE_BYTES = 5 * 1024 * 1024;
export const EVIDENCE_ENTITIES = {
  general: 'General', entry: 'Meter entry', target: 'Target', site: 'Site', aspect: 'Environmental aspect', objective: 'Objective', audit: 'Audit or review',
  finding: 'Audit finding', observation: 'Species record', activity: 'Conservation activity', check: 'Survival check',
  handover: 'Waste handover', obligation: 'Legal requirement or permit', risk: 'Risk or opportunity', document: 'Policy or procedure', readiness: 'Training or drill', action: 'Corrective action', habitat: 'Habitat area',
} as const;
export type EvidenceEntity = keyof typeof EVIDENCE_ENTITIES;

/** What may be uploaded, and the first bytes that file type must start with, so a renamed file is not accepted as something it is not. */
const TYPES: Record<string, { ext: string[]; magic?: number[][] }> = {
  'application/pdf': { ext: ['pdf'], magic: [[0x25, 0x50, 0x44, 0x46]] },
  'image/png': { ext: ['png'], magic: [[0x89, 0x50, 0x4e, 0x47]] },
  'image/jpeg': { ext: ['jpg', 'jpeg'], magic: [[0xff, 0xd8, 0xff]] },
  'image/webp': { ext: ['webp'], magic: [[0x52, 0x49, 0x46, 0x46]] },
  'text/csv': { ext: ['csv'] },
  'text/plain': { ext: ['txt'] },
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': { ext: ['xlsx'], magic: [[0x50, 0x4b, 0x03, 0x04]] },
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': { ext: ['docx'], magic: [[0x50, 0x4b, 0x03, 0x04]] },
};
export const ACCEPT = Object.values(TYPES).flatMap((v) => v.ext.map((e) => '.' + e)).join(',');

const extOf = (name: string) => name.split('.').pop()?.toLowerCase() ?? '';
function mimeFor(name: string, claimed: string): string | null {
  const ext = extOf(name);
  const hit = Object.entries(TYPES).find(([, v]) => v.ext.includes(ext));
  // The extension decides; the browser's claim must not contradict it. Spreadsheets and documents share a ZIP signature, so the extension tells them apart.
  if (!hit) return null;
  if (claimed && claimed !== 'application/octet-stream' && claimed !== hit[0] && !(hit[0] === 'text/csv' && claimed.startsWith('application/vnd.ms-excel'))) return null;
  return hit[0];
}

export const evidenceInput = z.object({ entity: z.enum(Object.keys(EVIDENCE_ENTITIES) as [EvidenceEntity, ...EvidenceEntity[]]).default('general'), entityId: z.string().uuid().optional(), note: z.string().trim().max(200).optional() });

async function entityBelongsTo(orgId: string, entity: EvidenceEntity, id: string): Promise<boolean> {
  const tables = { entry: t.envEntries, target: t.envTargets, site: t.envSites, aspect: t.emsAspects, objective: t.emsObjectives, audit: t.emsAudits, finding: t.emsFindings, observation: t.bioObservations, activity: t.bioActivities, check: t.bioChecks, handover: t.wasteHandovers, obligation: t.emsObligations, risk: t.emsRisks, document: t.emsDocuments, readiness: t.emsReadiness, action: t.emsActions, habitat: t.bioHabitats } as const;
  if (entity === 'general') return true;
  const tb = tables[entity];
  const [r] = await db.select({ id: tb.id }).from(tb).where(and(eq(tb.id, id), eq(tb.orgId, orgId))).limit(1);
  return !!r;
}

export async function attachEvidence(user: SessionUser, orgId: string, raw: z.input<typeof evidenceInput>, file: { name: string; type: string; size: number; bytes: Buffer }) {
  ensure(user, 'env:write');
  await assertOrgAccess(user, orgId);
  const i = evidenceInput.parse(raw);
  if (!file.size) throw new UserError('Choose a file to attach.');
  if (file.size > MAX_EVIDENCE_BYTES) throw new UserError('That file is larger than 5 MB. Reduce it, or upload a smaller scan.');
  const mime = mimeFor(file.name, file.type);
  if (!mime) throw new UserError('That kind of file is not accepted. Use PDF, PNG, JPG, WEBP, CSV, TXT, XLSX or DOCX.');
  const magic = TYPES[mime].magic;
  if (magic && !magic.some((m) => m.every((b, k) => file.bytes[k] === b))) throw new UserError('The file does not look like a real ' + extOf(file.name).toUpperCase() + ' file.');
  if (i.entity !== 'general') {
    if (!i.entityId) throw new UserError('Choose what this file is evidence for.');
    if (!(await entityBelongsTo(orgId, i.entity, i.entityId))) throw new UserError('The record to attach to was not found.');
  }
  const name = file.name.replace(/[\\/\u0000-\u001f"]/g, '_').slice(0, 120);
  const [row] = await db.insert(t.evidenceFiles).values({ orgId, entity: i.entity, entityId: i.entity === 'general' ? null : i.entityId!, filename: name, mime, size: file.size, sha256: createHash('sha256').update(file.bytes).digest('hex'), note: i.note ?? null, content: file.bytes, uploadedBy: user.id }).returning({ id: t.evidenceFiles.id, filename: t.evidenceFiles.filename, sha256: t.evidenceFiles.sha256 });
  await audit({ orgId, userId: user.id, action: 'evidence.attached', entity: 'evidence', entityId: row.id, detail: { filename: name, entity: i.entity, size: file.size, sha256: row.sha256 } });
  return row;
}

export async function listEvidence(user: SessionUser, orgId: string, opts: { entity?: string; entityId?: string } = {}) {
  ensure(user, 'env:read');
  await assertOrgAccess(user, orgId);
  const rows = await db.select({ id: t.evidenceFiles.id, entity: t.evidenceFiles.entity, entityId: t.evidenceFiles.entityId, filename: t.evidenceFiles.filename, mime: t.evidenceFiles.mime, size: t.evidenceFiles.size, sha256: t.evidenceFiles.sha256, note: t.evidenceFiles.note, createdAt: t.evidenceFiles.createdAt, by: t.users.name })
    .from(t.evidenceFiles).leftJoin(t.users, eq(t.users.id, t.evidenceFiles.uploadedBy))
    .where(and(eq(t.evidenceFiles.orgId, orgId), opts.entity ? eq(t.evidenceFiles.entity, opts.entity) : undefined, opts.entityId ? eq(t.evidenceFiles.entityId, opts.entityId) : undefined)).orderBy(desc(t.evidenceFiles.createdAt)).limit(500);
  return rows;
}

/** The file itself, for the download route. Access follows the organisation the file belongs to. */
export async function loadEvidence(user: SessionUser, id: string) {
  ensure(user, 'env:read');
  const [f] = await db.select().from(t.evidenceFiles).where(eq(t.evidenceFiles.id, id));
  if (!f) return null;
  try { await assertOrgAccess(user, f.orgId); } catch { return null; }
  return f;
}

export async function deleteEvidence(user: SessionUser, orgId: string, id: string) {
  ensure(user, 'env:write');
  await assertOrgAccess(user, orgId);
  const [f] = await db.delete(t.evidenceFiles).where(and(eq(t.evidenceFiles.id, id), eq(t.evidenceFiles.orgId, orgId))).returning({ filename: t.evidenceFiles.filename, sha256: t.evidenceFiles.sha256 });
  if (!f) throw new UserError('File not found.');
  await audit({ orgId, userId: user.id, action: 'evidence.deleted', entity: 'evidence', entityId: id, detail: { filename: f.filename, sha256: f.sha256 } });
}
