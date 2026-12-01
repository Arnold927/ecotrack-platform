import { boolean, customType, date, doublePrecision, index, integer, numeric, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { createdAt, id, tstz } from './_helpers';
import { organizations, users } from './core';

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' });

/** A place an organisation measures: a factory, an office, a farm, a hotel. Waste facilities stay in `facilities`. */
export const envSites = pgTable('env_sites', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  kind: text('kind').notNull().default('other'),
  address: text('address'),
  lat: doublePrecision('lat'),
  lon: doublePrecision('lon'),
  /** For intensity figures such as kWh per person. */
  headcount: integer('headcount'),
  floorAreaM2: doublePrecision('floor_area_m2'),
  active: boolean('active').notNull().default(true),
  createdAt: createdAt(),
}, (t) => [index('env_site_org_idx').on(t.orgId)]);

/**
 * Something that is read: a utility meter, a fuel tank, a sub-meter. `mode` says whether people type the amount used in a
 * period ('period', from a bill) or the running total shown on the meter ('register', the amount is worked out as the difference).
 * A meter with a key can also report on its own through /api/iot/meters.
 */
export const envMeters = pgTable('env_meters', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  siteId: uuid('site_id').notNull().references(() => envSites.id, { onDelete: 'cascade' }),
  code: text('code').notNull(),
  name: text('name').notNull(),
  metric: text('metric').notNull(),
  mode: text('mode').notNull().default('period'),
  apiKeyHash: text('api_key_hash'),
  lastReading: doublePrecision('last_reading'),
  lastReadingOn: date('last_reading_on'),
  lastSeenAt: tstz('last_seen_at'),
  active: boolean('active').notNull().default(true),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('env_meter_code_uq').on(t.orgId, t.code), uniqueIndex('env_meter_key_uq').on(t.apiKeyHash), index('env_meter_site_idx').on(t.siteId)]);

/** One amount used over a period. A bill for 20 March to 19 April is one entry; reports spread it over the days. */
export const envEntries = pgTable('env_entries', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  siteId: uuid('site_id').notNull().references(() => envSites.id, { onDelete: 'cascade' }),
  meterId: uuid('meter_id').references(() => envMeters.id, { onDelete: 'set null' }),
  metric: text('metric').notNull(),
  periodStart: date('period_start').notNull(),
  periodEnd: date('period_end').notNull(),
  quantity: doublePrecision('quantity').notNull(),
  /** The meter's running total at the end of the period, when it has one. */
  reading: doublePrecision('reading'),
  costKes: numeric('cost_kes', { precision: 14, scale: 2, mode: 'number' }),
  source: text('source').notNull().default('manual'),
  note: text('note'),
  enteredBy: uuid('entered_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
}, (t) => [index('env_entry_org_idx').on(t.orgId, t.periodStart), index('env_entry_meter_idx').on(t.meterId, t.periodEnd), index('env_entry_site_metric_idx').on(t.siteId, t.metric)]);

/** A target: change a measure by a share against a baseline, by a date. The baseline is worked out and frozen when the target is set. */
export const envTargets = pgTable('env_targets', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  siteId: uuid('site_id').references(() => envSites.id, { onDelete: 'set null' }),
  title: text('title').notNull(),
  metric: text('metric').notNull(),
  good: text('good').notNull(),
  changePct: doublePrecision('change_pct').notNull(),
  baselineFrom: date('baseline_from').notNull(),
  baselineTo: date('baseline_to').notNull(),
  baseline: doublePrecision('baseline').notNull(),
  dueOn: date('due_on').notNull(),
  owner: text('owner'),
  status: text('status').notNull().default('active'),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
}, (t) => [index('env_target_org_idx').on(t.orgId)]);

/** Files kept as proof: a utility bill, a meter photo, a certificate, an audit report. Stored in the database so they are backed up with it. */
export const evidenceFiles = pgTable('evidence_files', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  entity: text('entity').notNull(),
  entityId: uuid('entity_id'),
  filename: text('filename').notNull(),
  mime: text('mime').notNull(),
  size: integer('size').notNull(),
  sha256: text('sha256').notNull(),
  note: text('note'),
  content: bytea('content').notNull(),
  uploadedBy: uuid('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
}, (t) => [index('evidence_org_idx').on(t.orgId, t.createdAt), index('evidence_entity_idx').on(t.entity, t.entityId)]);

/** An organisation's own emission factor for a metric, laid over the built-in starting values. */
export const footprintFactors = pgTable('footprint_factors', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  metric: text('metric').notNull(),
  kgCo2ePerUnit: doublePrecision('kg_co2e_per_unit').notNull(),
  source: text('source'),
  setBy: uuid('set_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('footprint_factor_uq').on(t.orgId, t.metric)]);

/** A report that is generated by itself each month or year. The daily job `npm run reports:run-scheduled` does the work. */
export const reportSchedules = pgTable('report_schedules', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  kind: text('kind').notNull(),
  frequency: text('frequency').notNull(),
  active: boolean('active').notNull().default(true),
  lastPeriodEnd: date('last_period_end'),
  lastRunAt: tstz('last_run_at'),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('report_schedule_uq').on(t.orgId, t.kind, t.frequency)]);

// ------------------------------------------------------------------ environmental management system (ISO 14001 structure)

/** Environmental aspects register: what the organisation does that touches the environment, and how much it matters. */
export const emsAspects = pgTable('ems_aspects', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  activity: text('activity').notNull(),
  aspect: text('aspect').notNull(),
  impact: text('impact').notNull(),
  severity: integer('severity').notNull(),
  likelihood: integer('likelihood').notNull(),
  controls: text('controls'),
  owner: text('owner'),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
}, (t) => [index('ems_aspect_org_idx').on(t.orgId)]);

export const emsObjectives = pgTable('ems_objectives', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  aspectId: uuid('aspect_id').references(() => emsAspects.id, { onDelete: 'set null' }),
  targetId: uuid('target_id').references(() => envTargets.id, { onDelete: 'set null' }),
  owner: text('owner'),
  dueOn: date('due_on'),
  status: text('status').notNull().default('planned'),
  note: text('note'),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
}, (t) => [index('ems_objective_org_idx').on(t.orgId)]);

/** Internal audits, external audits and management reviews. */
export const emsAudits = pgTable('ems_audits', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  kind: text('kind').notNull(),
  title: text('title').notNull(),
  heldOn: date('held_on').notNull(),
  auditor: text('auditor'),
  scope: text('scope'),
  summary: text('summary'),
  status: text('status').notNull().default('planned'),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
}, (t) => [index('ems_audit_org_idx').on(t.orgId, t.heldOn)]);

export const emsFindings = pgTable('ems_findings', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  auditId: uuid('audit_id').notNull().references(() => emsAudits.id, { onDelete: 'cascade' }),
  clause: text('clause'),
  kind: text('kind').notNull(),
  description: text('description').notNull(),
  owner: text('owner'),
  dueOn: date('due_on'),
  status: text('status').notNull().default('open'),
  closedOn: date('closed_on'),
  closeNote: text('close_note'),
  createdAt: createdAt(),
}, (t) => [index('ems_finding_org_idx').on(t.orgId, t.status), index('ems_finding_audit_idx').on(t.auditId)]);

// ------------------------------------------------------------------ biodiversity and conservation

export const bioHabitats = pgTable('bio_habitats', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  siteId: uuid('site_id').notNull().references(() => envSites.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  type: text('type').notNull(),
  areaHa: doublePrecision('area_ha'),
  condition: text('condition').notNull().default('fair'),
  note: text('note'),
  createdAt: createdAt(),
}, (t) => [index('bio_habitat_org_idx').on(t.orgId)]);

export const bioObservations = pgTable('bio_observations', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  siteId: uuid('site_id').notNull().references(() => envSites.id, { onDelete: 'cascade' }),
  habitatId: uuid('habitat_id').references(() => bioHabitats.id, { onDelete: 'set null' }),
  observedOn: date('observed_on').notNull(),
  taxon: text('taxon').notNull(),
  commonName: text('common_name').notNull(),
  scientificName: text('scientific_name'),
  count: integer('count').notNull().default(1),
  /** IUCN Red List category as recorded by the person: LC, NT, VU, EN, CR, or unknown. */
  iucn: text('iucn').notNull().default('unknown'),
  method: text('method').notNull().default('walk'),
  observer: text('observer'),
  lat: doublePrecision('lat'),
  lon: doublePrecision('lon'),
  note: text('note'),
  enteredBy: uuid('entered_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
}, (t) => [index('bio_obs_org_idx').on(t.orgId, t.observedOn)]);

export const bioActivities = pgTable('bio_activities', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  siteId: uuid('site_id').notNull().references(() => envSites.id, { onDelete: 'cascade' }),
  habitatId: uuid('habitat_id').references(() => bioHabitats.id, { onDelete: 'set null' }),
  kind: text('kind').notNull(),
  title: text('title').notNull(),
  doneOn: date('done_on').notNull(),
  quantity: doublePrecision('quantity').notNull().default(0),
  unit: text('unit').notNull().default('trees'),
  plannedQuantity: doublePrecision('planned_quantity'),
  costKes: numeric('cost_kes', { precision: 14, scale: 2, mode: 'number' }),
  note: text('note'),
  enteredBy: uuid('entered_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
}, (t) => [index('bio_act_org_idx').on(t.orgId, t.doneOn)]);

/** A later visit to a restoration activity: how many of the trees or seedlings planted are alive. */
export const bioChecks = pgTable('bio_checks', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  activityId: uuid('activity_id').notNull().references(() => bioActivities.id, { onDelete: 'cascade' }),
  checkedOn: date('checked_on').notNull(),
  alive: integer('alive').notNull(),
  note: text('note'),
  enteredBy: uuid('entered_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
}, (t) => [index('bio_check_act_idx').on(t.activityId, t.checkedOn)]);

// ------------------------------------------------------------------ consultancy

/**
 * A consultancy's access to a client organisation's environmental records (and nothing else of theirs).
 * It exists because the consultancy created the client's workspace, or because the client gave a sharing code. The client can end it at any time.
 */
export const consultantLinks = pgTable('consultant_links', {
  id: id(),
  consultantOrgId: uuid('consultant_org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  clientOrgId: uuid('client_org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  status: text('status').notNull().default('active'),
  via: text('via').notNull().default('code'),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  endedAt: tstz('ended_at'),
  endedBy: uuid('ended_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
}, (t) => [index('consultant_link_consultant_idx').on(t.consultantOrgId, t.status), index('consultant_link_client_idx').on(t.clientOrgId, t.status)]);

/** A one-time code a client gives to a consultancy so it can be linked. Only the hash is kept. */
export const shareCodes = pgTable('share_codes', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  codeHash: text('code_hash').notNull(),
  expiresAt: tstz('expires_at').notNull(),
  usedAt: tstz('used_at'),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('share_code_hash_uq').on(t.codeHash)]);
