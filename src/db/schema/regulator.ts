import { pgTable, text, boolean, integer, jsonb, uuid, doublePrecision, index, uniqueIndex, date } from 'drizzle-orm/pg-core';
import { id, createdAt, tstz, money } from './_helpers';
import { organizations, users, uploads } from './core';
import { facilities, zones } from './waste';

export const feeSchedule = pgTable('fee_schedule', {
  id: id(),
  key: text('key').notNull(),
  label: text('label').notNull(),
  amountKes: money('amount_kes').notNull(),
  note: text('note'),
  updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: tstz('updated_at').notNull().defaultNow(),
}, (t) => [uniqueIndex('fee_key_uq').on(t.key)]);

export const licenseApplications = pgTable('license_applications', {
  id: id(),
  code: text('code').notNull(),
  applicantOrgId: uuid('applicant_org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  licenseType: text('license_type').notNull(),
  kind: text('kind').notNull().default('new'),
  status: text('status').notNull().default('submitted'),
  details: jsonb('details').$type<Record<string, unknown>>().notNull().default({}),
  documentIds: uuid('document_ids').array().notNull().default([]),
  decisionNote: text('decision_note'),
  decidedBy: uuid('decided_by').references(() => users.id, { onDelete: 'set null' }),
  decidedAt: tstz('decided_at'),
  submittedBy: uuid('submitted_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('licapp_code_uq').on(t.code)]);

export const licenses = pgTable('licenses', {
  id: id(),
  number: text('number').notNull(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  licenseType: text('license_type').notNull(),
  status: text('status').notNull().default('active'),
  issuedAt: date('issued_at').notNull(),
  expiresAt: date('expires_at').notNull(),
  applicationId: uuid('application_id').references(() => licenseApplications.id, { onDelete: 'set null' }),
  verifyToken: text('verify_token').notNull(),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('license_no_uq').on(t.number), uniqueIndex('license_verify_uq').on(t.verifyToken), index('license_org_idx').on(t.orgId)]);

export const inspections = pgTable('inspections', {
  id: id(),
  code: text('code').notNull(),
  targetOrgId: uuid('target_org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  facilityId: uuid('facility_id').references(() => facilities.id, { onDelete: 'set null' }),
  inspectorId: uuid('inspector_id').references(() => users.id, { onDelete: 'set null' }),
  scheduledFor: date('scheduled_for').notNull(),
  status: text('status').notNull().default('scheduled'),
  result: text('result'),
  checklist: jsonb('checklist').$type<Record<string, boolean>>().notNull().default({}),
  findings: text('findings'),
  actions: text('actions'),
  completedAt: tstz('completed_at'),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('inspection_code_uq').on(t.code)]);

export const enforcementCases = pgTable('enforcement_cases', {
  id: id(),
  code: text('code').notNull(),
  targetOrgId: uuid('target_org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  inspectionId: uuid('inspection_id').references(() => inspections.id, { onDelete: 'set null' }),
  violation: text('violation').notNull(),
  severity: text('severity').notNull().default('minor'),
  status: text('status').notNull().default('open'),
  penaltyKes: money('penalty_kes').notNull().default(0),
  dueAt: date('due_at'),
  invoiceId: uuid('invoice_id'),
  timeline: jsonb('timeline').$type<{ at: string; by?: string; event: string }[]>().notNull().default([]),
  resolution: text('resolution'),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('case_code_uq').on(t.code)]);

export const contracts = pgTable('contracts', {
  id: id(),
  municipalityOrgId: uuid('municipality_org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  contractorOrgId: uuid('contractor_org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  zoneId: uuid('zone_id').references(() => zones.id, { onDelete: 'set null' }),
  scope: text('scope').notNull(),
  startsOn: date('starts_on').notNull(),
  endsOn: date('ends_on').notNull(),
  targetResponseHours: integer('target_response_hours').notNull().default(24),
  targetCoveragePct: integer('target_coverage_pct').notNull().default(95),
  annualFeeKes: money('annual_fee_kes').notNull().default(0),
  status: text('status').notNull().default('active'),
  createdAt: createdAt(),
});

export const regDocuments = pgTable('reg_documents', {
  id: id(),
  orgId: uuid('org_id').references(() => organizations.id, { onDelete: 'cascade' }),
  kind: text('kind').notNull(),
  title: text('title').notNull(),
  body: text('body'),
  uploadId: uuid('upload_id').references(() => uploads.id, { onDelete: 'set null' }),
  audience: text('audience').notNull().default('all'),
  uploadedBy: uuid('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
});

export const complianceTasks = pgTable('compliance_tasks', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  authority: text('authority').notNull(),
  title: text('title').notNull(),
  relatedTo: text('related_to'),
  dueDate: date('due_date').notNull(),
  status: text('status').notNull().default('upcoming'),
  evidenceUploadId: uuid('evidence_upload_id').references(() => uploads.id, { onDelete: 'set null' }),
  completedAt: tstz('completed_at'),
  createdAt: createdAt(),
}, (t) => [index('ctask_org_idx').on(t.orgId, t.dueDate)]);

export const trainingEvents = pgTable('training_events', {
  id: id(),
  orgId: uuid('org_id').references(() => organizations.id, { onDelete: 'cascade' }),
  kind: text('kind').notNull(),
  title: text('title').notNull(),
  description: text('description'),
  startsAt: tstz('starts_at'),
  audience: text('audience').notNull().default('all'),
  url: text('url'),
  createdAt: createdAt(),
});

export const trainingRegistrations = pgTable('training_registrations', {
  id: id(),
  eventId: uuid('event_id').notNull().references(() => trainingEvents.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('treg_uq').on(t.eventId, t.userId)]);

export const citizenReports = pgTable('citizen_reports', {
  id: id(),
  code: text('code').notNull(),
  municipalityOrgId: uuid('municipality_org_id').references(() => organizations.id, { onDelete: 'set null' }),
  reporterId: uuid('reporter_id').references(() => users.id, { onDelete: 'set null' }),
  contactPhone: text('contact_phone'),
  contactEmail: text('contact_email'),
  type: text('type').notNull(),
  details: text('details'),
  locationText: text('location_text').notNull(),
  lat: doublePrecision('lat'),
  lon: doublePrecision('lon'),
  photoUploadId: uuid('photo_upload_id').references(() => uploads.id, { onDelete: 'set null' }),
  status: text('status').notNull().default('new'),
  priority: text('priority').notNull().default('normal'),
  zoneId: uuid('zone_id').references(() => zones.id, { onDelete: 'set null' }),
  assignedOrgId: uuid('assigned_org_id').references(() => organizations.id, { onDelete: 'set null' }),
  assignedNote: text('assigned_note'),
  firstResponseAt: tstz('first_response_at'),
  resolvedAt: tstz('resolved_at'),
  feedbackRating: integer('feedback_rating'),
  feedbackNote: text('feedback_note'),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('creport_code_uq').on(t.code), index('creport_status_idx').on(t.status, t.createdAt)]);

export const reportEvents = pgTable('report_events', {
  id: id(),
  reportId: uuid('report_id').notNull().references(() => citizenReports.id, { onDelete: 'cascade' }),
  event: text('event').notNull(),
  by: uuid('by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
});
