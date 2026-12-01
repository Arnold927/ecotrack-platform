import 'server-only';
import { and, asc, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, t } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import type { SessionUser } from '../auth/session';
import { ensure } from '../auth/guard';
import { assertOrgAccess } from './access';
import { dateStr, todayStr } from './base';
import { addDaysStr } from '@/domain/environment';

export const HABITAT_TYPES = { forest: 'Forest', woodland: 'Woodland or bush', wetland: 'Wetland', riparian: 'River bank', grassland: 'Grassland', farmland: 'Farmland', urban_green: 'Garden or green space', coastal: 'Coastal', other: 'Other' } as const;
export const CONDITIONS = { good: 'Good', fair: 'Fair', poor: 'Poor' } as const;
export const TAXA = { bird: 'Bird', mammal: 'Mammal', reptile: 'Reptile', amphibian: 'Amphibian', fish: 'Fish', insect: 'Insect', plant: 'Plant', tree: 'Tree', fungi: 'Fungus', other: 'Other' } as const;
export const IUCN = { LC: 'Least concern', NT: 'Near threatened', VU: 'Vulnerable', EN: 'Endangered', CR: 'Critically endangered', unknown: 'Not checked' } as const;
export const THREATENED = ['VU', 'EN', 'CR'];
export const METHODS = { walk: 'Walk-through', survey: 'Formal survey', camera_trap: 'Camera trap', acoustic: 'Sound recorder', citizen: 'Reported by a visitor or staff' } as const;
export const ACTIVITY_KINDS = {
  tree_planting: { label: 'Tree planting', unit: 'trees' }, habitat_restoration: { label: 'Habitat restoration', unit: 'ha' }, invasive_removal: { label: 'Invasive species removal', unit: 'ha' },
  wetland_rehab: { label: 'Wetland rehabilitation', unit: 'ha' }, fencing: { label: 'Fencing or buffer strip', unit: 'm' }, monitoring: { label: 'Monitoring survey', unit: 'surveys' }, awareness: { label: 'Awareness or training', unit: 'people' },
} as const;
type Key<T> = [keyof T & string, ...(keyof T & string)[]];
const keys = <T extends object>(o: T) => Object.keys(o) as Key<T>;
const opt = (n: number) => z.string().trim().max(n).optional();

export const habitatInput = z.object({ siteId: z.string().uuid(), name: z.string().trim().min(2, 'Name the area.').max(80), type: z.enum(keys(HABITAT_TYPES)), areaHa: z.coerce.number().min(0).max(1e6).optional(), condition: z.enum(keys(CONDITIONS)).default('fair'), lat: z.coerce.number().min(-90).max(90).optional(), lon: z.coerce.number().min(-180).max(180).optional(), note: opt(300) });
export const observationInput = z.object({
  siteId: z.string().uuid(), habitatId: z.string().uuid().optional(), observedOn: dateStr('Choose the date.'), taxon: z.enum(keys(TAXA)),
  commonName: z.string().trim().min(2, 'Enter the common name.').max(80), scientificName: opt(100), count: z.coerce.number().int().min(1, 'Enter how many.').max(1_000_000).default(1),
  iucn: z.enum(keys(IUCN)).default('unknown'), method: z.enum(keys(METHODS)).default('walk'), observer: opt(80),
  lat: z.coerce.number().min(-90).max(90).optional(), lon: z.coerce.number().min(-180).max(180).optional(), note: opt(300),
});
export const activityInput = z.object({
  siteId: z.string().uuid(), habitatId: z.string().uuid().optional(), kind: z.enum(keys(ACTIVITY_KINDS)), title: z.string().trim().min(3, 'Give it a title.').max(120), doneOn: dateStr('Choose the date.'),
  quantity: z.coerce.number({ message: 'Enter a number.' }).min(0).max(1e9), plannedQuantity: z.coerce.number().min(0).max(1e9).optional(), costKes: z.coerce.number().min(0).max(1e10).optional(), note: opt(300),
});
export const checkInput = z.object({ activityId: z.string().uuid(), checkedOn: dateStr('Choose the date.'), alive: z.coerce.number({ message: 'Enter a number.' }).int().min(0), note: opt(300) });

async function siteOk(orgId: string, siteId: string, habitatId?: string) {
  const [s] = await db.select({ id: t.envSites.id }).from(t.envSites).where(and(eq(t.envSites.id, siteId), eq(t.envSites.orgId, orgId), eq(t.envSites.active, true)));
  if (!s) throw new UserError('Site not found.');
  if (habitatId) { const [h] = await db.select({ id: t.bioHabitats.id }).from(t.bioHabitats).where(and(eq(t.bioHabitats.id, habitatId), eq(t.bioHabitats.orgId, orgId), eq(t.bioHabitats.siteId, siteId))); if (!h) throw new UserError('That area does not belong to this site.'); }
}

export async function addHabitat(user: SessionUser, orgId: string, raw: z.input<typeof habitatInput>) {
  ensure(user, 'env:write'); await assertOrgAccess(user, orgId);
  const i = habitatInput.parse(raw); await siteOk(orgId, i.siteId);
  if ((i.lat == null) !== (i.lon == null)) throw new UserError('Give both the latitude and the longitude, or neither.');
  const [r] = await db.insert(t.bioHabitats).values({ orgId, ...i, areaHa: i.areaHa ?? null, lat: i.lat ?? null, lon: i.lon ?? null, note: i.note ?? null }).returning();
  await audit({ orgId, userId: user.id, action: 'bio.habitat_added', entity: 'bio_habitat', entityId: r.id, detail: { name: r.name, type: r.type } });
  return r;
}
export async function setHabitatCondition(user: SessionUser, orgId: string, id: string, condition: string) {
  ensure(user, 'env:write'); await assertOrgAccess(user, orgId);
  if (!(condition in CONDITIONS)) throw new UserError('Choose good, fair or poor.');
  const [r] = await db.update(t.bioHabitats).set({ condition }).where(and(eq(t.bioHabitats.id, id), eq(t.bioHabitats.orgId, orgId))).returning();
  if (!r) throw new UserError('Area not found.');
  await audit({ orgId, userId: user.id, action: 'bio.habitat_condition', entity: 'bio_habitat', entityId: id, detail: { name: r.name, condition } });
}
export async function addObservation(user: SessionUser, orgId: string, raw: z.input<typeof observationInput>) {
  ensure(user, 'env:write'); await assertOrgAccess(user, orgId);
  const i = observationInput.parse(raw); await siteOk(orgId, i.siteId, i.habitatId);
  if (i.observedOn > todayStr()) throw new UserError('That date is in the future.');
  if ((i.lat == null) !== (i.lon == null)) throw new UserError('Give both the latitude and the longitude, or neither.');
  const [r] = await db.insert(t.bioObservations).values({ orgId, ...i, habitatId: i.habitatId ?? null, scientificName: i.scientificName ?? null, observer: i.observer ?? user.name, lat: i.lat ?? null, lon: i.lon ?? null, note: i.note ?? null, enteredBy: user.id }).returning();
  await audit({ orgId, userId: user.id, action: 'bio.observation', entity: 'bio_observation', entityId: r.id, detail: { name: r.commonName, count: r.count, iucn: r.iucn } });
  return r;
}
export async function addActivity(user: SessionUser, orgId: string, raw: z.input<typeof activityInput>) {
  ensure(user, 'env:write'); await assertOrgAccess(user, orgId);
  const i = activityInput.parse(raw); await siteOk(orgId, i.siteId, i.habitatId);
  if (i.doneOn > todayStr()) throw new UserError('That date is in the future. Record the activity once it is done.');
  const [r] = await db.insert(t.bioActivities).values({ orgId, siteId: i.siteId, habitatId: i.habitatId ?? null, kind: i.kind, title: i.title, doneOn: i.doneOn, quantity: i.quantity, unit: ACTIVITY_KINDS[i.kind].unit, plannedQuantity: i.plannedQuantity ?? null, costKes: i.costKes ?? null, note: i.note ?? null, enteredBy: user.id }).returning();
  await audit({ orgId, userId: user.id, action: 'bio.activity', entity: 'bio_activity', entityId: r.id, detail: { kind: i.kind, quantity: i.quantity, unit: r.unit } });
  return r;
}
export async function addCheck(user: SessionUser, orgId: string, raw: z.input<typeof checkInput>) {
  ensure(user, 'env:write'); await assertOrgAccess(user, orgId);
  const i = checkInput.parse(raw);
  const [a] = await db.select().from(t.bioActivities).where(and(eq(t.bioActivities.id, i.activityId), eq(t.bioActivities.orgId, orgId)));
  if (!a) throw new UserError('Activity not found.');
  if (a.kind !== 'tree_planting') throw new UserError('Survival checks are for tree planting.');
  if (i.alive > a.quantity) throw new UserError(`Only ${a.quantity} trees were planted, so more than that cannot be alive.`);
  if (i.checkedOn < a.doneOn) throw new UserError('The check is dated before the planting.');
  if (i.checkedOn > todayStr()) throw new UserError('That date is in the future.');
  const [r] = await db.insert(t.bioChecks).values({ orgId, activityId: a.id, checkedOn: i.checkedOn, alive: i.alive, note: i.note ?? null, enteredBy: user.id }).returning();
  await audit({ orgId, userId: user.id, action: 'bio.check', entity: 'bio_check', entityId: r.id, detail: { alive: i.alive, planted: a.quantity } });
  return r;
}

/** Everything the biodiversity page shows for a period. */
export async function biodiversityOverview(user: SessionUser, orgId: string, from: string, to: string) {
  ensure(user, 'env:read');
  const org = await assertOrgAccess(user, orgId);
  const [sites, habitats, obs, acts, checks] = await Promise.all([
    db.select().from(t.envSites).where(and(eq(t.envSites.orgId, orgId), eq(t.envSites.active, true))).orderBy(asc(t.envSites.name)),
    db.select().from(t.bioHabitats).where(eq(t.bioHabitats.orgId, orgId)).orderBy(asc(t.bioHabitats.name)),
    db.select({ o: t.bioObservations, site: t.envSites.name }).from(t.bioObservations).innerJoin(t.envSites, eq(t.envSites.id, t.bioObservations.siteId)).where(and(eq(t.bioObservations.orgId, orgId), gte(t.bioObservations.observedOn, from), lte(t.bioObservations.observedOn, to))).orderBy(desc(t.bioObservations.observedOn)).limit(1000),
    db.select({ a: t.bioActivities, site: t.envSites.name }).from(t.bioActivities).innerJoin(t.envSites, eq(t.envSites.id, t.bioActivities.siteId)).where(and(eq(t.bioActivities.orgId, orgId), lte(t.bioActivities.doneOn, to))).orderBy(desc(t.bioActivities.doneOn)),
    db.select().from(t.bioChecks).where(eq(t.bioChecks.orgId, orgId)).orderBy(desc(t.bioChecks.checkedOn)),
  ]);
  const o = obs.map((r) => r.o);
  const speciesKey = (r: typeof o[number]) => (r.scientificName?.trim() || r.commonName.trim()).toLowerCase();
  const species = new Map<string, { name: string; taxon: string; iucn: string; count: number; last: string }>();
  for (const r of o) { const k = speciesKey(r); const s = species.get(k); if (s) { s.count += r.count; if (r.observedOn > s.last) s.last = r.observedOn; if (r.iucn !== 'unknown') s.iucn = r.iucn; } else species.set(k, { name: r.commonName, taxon: r.taxon, iucn: r.iucn, count: r.count, last: r.observedOn }); }
  const byTaxon: Record<string, number> = {};
  for (const s of species.values()) byTaxon[s.taxon] = (byTaxon[s.taxon] ?? 0) + 1;
  const latestCheck = new Map<string, typeof checks[number]>();
  for (const c of checks) if (!latestCheck.has(c.activityId)) latestCheck.set(c.activityId, c);
  const inPeriod = acts.filter((r) => r.a.doneOn >= from);
  const planting = acts.filter((r) => r.a.kind === 'tree_planting');
  const planted = planting.reduce((s, r) => s + r.a.quantity, 0);
  const alive = planting.reduce((s, r) => s + (latestCheck.get(r.a.id)?.alive ?? 0), 0);
  const checkedPlanted = planting.filter((r) => latestCheck.has(r.a.id)).reduce((s, r) => s + r.a.quantity, 0);
  const ids = [...o.map((r) => r.id), ...acts.map((r) => r.a.id), ...habitats.map((h) => h.id)];
  const fileRows = ids.length ? await db.select({ entityId: t.evidenceFiles.entityId, n: sql<number>`count(*)::int` }).from(t.evidenceFiles).where(and(eq(t.evidenceFiles.orgId, orgId), inArray(t.evidenceFiles.entityId, ids))).groupBy(t.evidenceFiles.entityId) : [];
  const files = new Map(fileRows.map((f) => [f.entityId, f.n]));
  const area = (kinds: string[]) => inPeriod.filter((r) => kinds.includes(r.a.kind)).reduce((s, r) => s + r.a.quantity, 0);
  return {
    org, sites, habitats: habitats.map((h) => ({ ...h, site: sites.find((s) => s.id === h.siteId)?.name ?? '', files: files.get(h.id) ?? 0 })),
    observations: obs.map((r) => ({ ...r.o, site: r.site, files: files.get(r.o.id) ?? 0 })),
    species: [...species.values()].sort((a, b) => b.count - a.count),
    richness: species.size, threatened: [...species.values()].filter((s) => THREATENED.includes(s.iucn)), byTaxon, records: o.length, individuals: o.reduce((s, r) => s + r.count, 0),
    habitatHa: habitats.reduce((s, h) => s + (h.areaHa ?? 0), 0), habitatPoor: habitats.filter((h) => h.condition === 'poor').length,
    activities: acts.map((r) => ({ ...r.a, site: r.site, files: files.get(r.a.id) ?? 0, latest: latestCheck.get(r.a.id) ?? null, survival: r.a.kind === 'tree_planting' && latestCheck.get(r.a.id) && r.a.quantity ? latestCheck.get(r.a.id)!.alive / r.a.quantity : null })),
    restoration: { treesPlanted: inPeriod.filter((r) => r.a.kind === 'tree_planting').reduce((s, r) => s + r.a.quantity, 0), plantedAllTime: planted, survival: checkedPlanted > 0 ? alive / checkedPlanted : null, checkedShare: planted > 0 ? checkedPlanted / planted : null, hectaresRestored: area(['habitat_restoration', 'wetland_rehab']), hectaresCleared: area(['invasive_removal']), activities: inPeriod.length, costKes: inPeriod.reduce((s, r) => s + (r.a.costKes ?? 0), 0) },
    checks,
  };
}
export const DEFAULT_BIO_PERIOD = () => { const to = todayStr(); return { from: addDaysStr(to, -364), to }; };
