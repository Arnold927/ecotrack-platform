import 'server-only';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, t } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import type { SessionUser } from '../auth/session';
import { ensure } from '../auth/guard';

/** A consultancy's name line and logo, printed on the reports it prepares for clients. A small PNG or JPG; the file is checked, not trusted. */
export const MAX_LOGO_BYTES = 300 * 1024;
const MAGIC: Record<string, number[]> = { 'image/png': [0x89, 0x50, 0x4e, 0x47], 'image/jpeg': [0xff, 0xd8, 0xff] };

export const brandingInput = z.object({ footerText: z.string().trim().max(160).optional(), removeLogo: z.coerce.boolean().optional() });

function ownOrg(user: SessionUser): string {
  if (user.role !== 'consultant' || !user.orgId) throw new UserError('Report branding is set by a consultancy for its own reports.');
  return user.orgId;
}

export async function getBranding(user: SessionUser) {
  ensure(user, 'consultancy:manage');
  const orgId = ownOrg(user);
  const [b] = await db.select({ mime: t.orgBranding.mime, footerText: t.orgBranding.footerText, hasLogo: t.orgBranding.logo, updatedAt: t.orgBranding.updatedAt }).from(t.orgBranding).where(eq(t.orgBranding.orgId, orgId));
  return { orgId, name: user.orgName ?? '', hasLogo: !!b?.hasLogo, footerText: b?.footerText ?? '', updatedAt: b?.updatedAt ?? null };
}

export async function saveBranding(user: SessionUser, raw: z.input<typeof brandingInput>, file?: { name: string; type: string; size: number; bytes: Buffer }) {
  ensure(user, 'consultancy:manage');
  const orgId = ownOrg(user);
  const i = brandingInput.parse(raw);
  let logo: Buffer | null | undefined, mime: string | null | undefined;
  if (file && file.size) {
    if (file.size > MAX_LOGO_BYTES) throw new UserError('The logo is larger than 300 KB. Export a smaller PNG or JPG.');
    const type = file.type === 'image/jpg' ? 'image/jpeg' : file.type;
    const magic = MAGIC[type];
    if (!magic) throw new UserError('Use a PNG or JPG logo.');
    if (!magic.every((b, k) => file.bytes[k] === b)) throw new UserError('That file does not look like a real ' + (type === 'image/png' ? 'PNG' : 'JPG') + ' image.');
    logo = file.bytes; mime = type;
  } else if (i.removeLogo) { logo = null; mime = null; }
  await db.insert(t.orgBranding).values({ orgId, logo: logo ?? null, mime: mime ?? null, footerText: i.footerText || null, updatedBy: user.id })
    .onConflictDoUpdate({ target: t.orgBranding.orgId, set: { ...(logo !== undefined ? { logo, mime } : {}), footerText: i.footerText || null, updatedBy: user.id, updatedAt: new Date() } });
  await audit({ orgId, userId: user.id, action: 'branding.saved', entity: 'org_branding', entityId: orgId, detail: { logo: logo === undefined ? 'unchanged' : logo ? 'set' : 'removed' } });
}

/** For drawing the PDF. No person is involved: the organisation id comes from the saved report. */
export async function loadBranding(orgId: string): Promise<{ logo: Buffer | null; mime: string | null; footerText: string | null }> {
  const [b] = await db.select({ logo: t.orgBranding.logo, mime: t.orgBranding.mime, footerText: t.orgBranding.footerText }).from(t.orgBranding).where(eq(t.orgBranding.orgId, orgId));
  return b ?? { logo: null, mime: null, footerText: null };
}
