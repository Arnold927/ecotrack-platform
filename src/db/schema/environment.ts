import { boolean, customType, date, doublePrecision, index, integer, numeric, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { createdAt, id, tstz } from './_helpers';
import { organizations, savedReports, users } from './core';
import { manifests, processingBatches } from './waste';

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

/**
 * A business hands its own waste to a collector, recycler or disposal site. The business declares the weight; the receiver, when it is
 * on the platform, confirms or corrects it. Each handover also becomes a waste entry in the environmental records, so the two agree.
 */
export const wasteHandovers = pgTable('waste_handovers', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  siteId: uuid('site_id').notNull().references(() => envSites.id, { onDelete: 'cascade' }),
  handedOn: date('handed_on').notNull(),
  metric: text('metric').notNull(),
  declaredKg: doublePrecision('declared_kg').notNull(),
  receiverOrgId: uuid('receiver_org_id').references(() => organizations.id, { onDelete: 'set null' }),
  receiverName: text('receiver_name').notNull(),
  reference: text('reference'),
  status: text('status').notNull().default('declared'),
  confirmedKg: doublePrecision('confirmed_kg'),
  confirmedBy: uuid('confirmed_by').references(() => users.id, { onDelete: 'set null' }),
  confirmedAt: tstz('confirmed_at'),
  /** Set by the receiver when it confirms: the manifest the load travelled on and the processing batch it ended up in. */
  manifestId: uuid('manifest_id').references(() => manifests.id, { onDelete: 'set null' }),
  batchId: uuid('batch_id').references(() => processingBatches.id, { onDelete: 'set null' }),
  note: text('note'),
  enteredBy: uuid('entered_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
}, (t) => [index('waste_handover_org_idx').on(t.orgId, t.handedOn), index('waste_handover_receiver_idx').on(t.receiverOrgId, t.status)]);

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
  /** 'measured' from a meter or a bill, or 'estimated' when the figure is a best guess. Verifiers see the difference. */
  quality: text('quality').notNull().default('measured'),
  /** 'high' or 'low' when the amount per day is far from this meter's usual level, so someone checks it. */
  flag: text('flag'),
  handoverId: uuid('handover_id').references(() => wasteHandovers.id, { onDelete: 'cascade' }),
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
  lat: doublePrecision('lat'),
  lon: doublePrecision('lon'),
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
  /** 'write' for a consultancy that enters and prepares records, 'read' for a verifier that only checks them. */
  access: text('access').notNull().default('write'),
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
  /** What the code grants: 'write' (a consultancy) or 'read' (a verifier). */
  access: text('access').notNull().default('write'),
  expiresAt: tstz('expires_at').notNull(),
  usedAt: tstz('used_at'),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('share_code_hash_uq').on(t.codeHash)]);

// ------------------------------------------------------------------ sign-off, branding and alerts

/** Each step of the review of a saved report: approved by the organisation, then verified by an independent verifier. A rejection is kept too. */
export const reportSignoffs = pgTable('report_signoffs', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  reportId: uuid('report_id').notNull().references(() => savedReports.id, { onDelete: 'cascade' }),
  stage: text('stage').notNull(),
  decision: text('decision').notNull(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
  signerName: text('signer_name').notNull(),
  signerOrg: text('signer_org'),
  note: text('note'),
  /** The report's fingerprint at the moment of signing, so a later change shows up. */
  hashAtSign: text('hash_at_sign').notNull(),
  createdAt: createdAt(),
}, (t) => [index('report_signoff_report_idx').on(t.reportId, t.createdAt), index('report_signoff_org_idx').on(t.orgId)]);

/** A consultancy's name line and logo for the reports it prepares for clients. One per organisation. */
export const orgBranding = pgTable('org_branding', {
  orgId: uuid('org_id').primaryKey().references(() => organizations.id, { onDelete: 'cascade' }),
  logo: bytea('logo'),
  mime: text('mime'),
  footerText: text('footer_text'),
  updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: tstz('updated_at').notNull().defaultNow(),
});

/** Which alerts have already been sent, so a quiet meter or an expiring permit is announced once and not every day. */
export const envAlertLog = pgTable('env_alert_log', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  alertKey: text('alert_key').notNull(),
  /** When the item went out in an email digest. Empty until then, so a failed send is tried again the next day. */
  emailedAt: tstz('emailed_at'),
  /** When an urgent item went out by SMS. Empty until then, so a failed or night-time send is tried at the next run. */
  smsAt: tstz('sms_at'),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('env_alert_uq').on(t.orgId, t.alertKey)]);

// ------------------------------------------------------------------ more of the ISO 14001 record keeping

/** Legal and other requirements: laws, permits, licences and customer commitments, with the dates that matter. */
export const emsObligations = pgTable('ems_obligations', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  kind: text('kind').notNull(),
  title: text('title').notNull(),
  authority: text('authority'),
  reference: text('reference'),
  requirement: text('requirement'),
  appliesTo: text('applies_to'),
  owner: text('owner'),
  issuedOn: date('issued_on'),
  expiresOn: date('expires_on'),
  reviewEveryMonths: integer('review_every_months'),
  lastReviewedOn: date('last_reviewed_on'),
  status: text('status').notNull().default('active'),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
}, (t) => [index('ems_obligation_org_idx').on(t.orgId, t.expiresOn)]);

/** Risks and opportunities that the management system has to address (ISO 14001 clause 6.1). */
export const emsRisks = pgTable('ems_risks', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  kind: text('kind').notNull(),
  title: text('title').notNull(),
  description: text('description'),
  likelihood: integer('likelihood').notNull(),
  impact: integer('impact').notNull(),
  action: text('action'),
  owner: text('owner'),
  status: text('status').notNull().default('open'),
  reviewOn: date('review_on'),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
}, (t) => [index('ems_risk_org_idx').on(t.orgId, t.status)]);

/** Corrective actions: what is done about a finding or an incident, who does it, and whether it worked. */
export const emsActions = pgTable('ems_actions', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  findingId: uuid('finding_id').references(() => emsFindings.id, { onDelete: 'cascade' }),
  source: text('source').notNull().default('finding'),
  description: text('description').notNull(),
  rootCause: text('root_cause'),
  owner: text('owner'),
  dueOn: date('due_on').notNull(),
  status: text('status').notNull().default('open'),
  doneOn: date('done_on'),
  effectiveness: text('effectiveness'),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
}, (t) => [index('ems_action_org_idx').on(t.orgId, t.status), index('ems_action_finding_idx').on(t.findingId)]);

/** The documented information list: policy, procedures and records, with the version and when each is next reviewed. The file itself is attached as evidence. */
export const emsDocuments = pgTable('ems_documents', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  kind: text('kind').notNull(),
  version: text('version').notNull().default('1.0'),
  owner: text('owner'),
  approvedOn: date('approved_on'),
  reviewDueOn: date('review_due_on'),
  note: text('note'),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
}, (t) => [index('ems_document_org_idx').on(t.orgId)]);

/** Training sessions and emergency drills: who took part, when it was held, and when it is next due. */
export const emsReadiness = pgTable('ems_readiness', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  kind: text('kind').notNull(),
  title: text('title').notNull(),
  heldOn: date('held_on').notNull(),
  nextDueOn: date('next_due_on'),
  participants: text('participants'),
  headcount: integer('headcount'),
  trainer: text('trainer'),
  outcome: text('outcome'),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
}, (t) => [index('ems_readiness_org_idx').on(t.orgId, t.heldOn)]);
