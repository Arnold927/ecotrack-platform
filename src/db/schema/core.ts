import { pgTable, pgEnum, text, boolean, integer, jsonb, bigserial, uuid, doublePrecision, index, uniqueIndex, primaryKey } from 'drizzle-orm/pg-core';
import { id, createdAt, updatedAt, tstz } from './_helpers';

export const orgType = pgEnum('org_type', ['operator', 'recycler', 'municipality', 'regulator', 'producer', 'pro', 'ngo', 'cbo', 'funder', 'business', 'consultant', 'verifier']);
export const userRole = pgEnum('user_role', [
  'administrator', 'fleet_manager', 'accountant', 'client_manager', 'waste_recycler', 'waste_collector',
  'municipality', 'nema_officer', 'producer', 'ngo_partner', 'funder', 'client_user', 'community_user', 'platform_admin',
  'env_manager', 'consultant', 'verifier',
]);
export const accountStatus = pgEnum('account_status', ['active', 'pending', 'suspended']);

export const organizations = pgTable('organizations', {
  id: id(),
  type: orgType('type').notNull(),
  name: text('name').notNull(),
  slug: text('slug').notNull(),
  kraPin: text('kra_pin'),
  licenseNo: text('license_no'),
  county: text('county'),
  address: text('address'),
  phone: text('phone'),
  email: text('email'),
  lat: doublePrecision('lat'),
  lon: doublePrecision('lon'),
  status: accountStatus('status').notNull().default('active'),
  settings: jsonb('settings').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('org_slug_uq').on(t.slug), index('org_type_idx').on(t.type)]);

export const users = pgTable('users', {
  id: id(),
  orgId: uuid('org_id').references(() => organizations.id, { onDelete: 'set null' }),
  name: text('name').notNull(),
  email: text('email').notNull(),
  phone: text('phone'),
  passwordHash: text('password_hash').notNull(),
  role: userRole('role').notNull(),
  status: text('status').notNull().default('active'),
  points: integer('points').notNull().default(0),
  lastLoginAt: tstz('last_login_at'),
  failedLogins: integer('failed_logins').notNull().default(0),
  lockedUntil: tstz('locked_until'),
  /** Two-step sign-in. The secret is sealed; it only counts once totpEnabledAt is set. Recovery codes are stored as keyed hashes. */
  totpSecret: text('totp_secret'),
  totpEnabledAt: tstz('totp_enabled_at'),
  totpLastStep: integer('totp_last_step'),
  recoveryCodes: jsonb('recovery_codes').$type<string[]>().notNull().default([]),
  /** Whether this person is emailed the daily digest of environmental reminders for their organisation. On unless they turn it off. */
  envAlertEmails: boolean('env_alert_emails').notNull().default(true),
  /** Whether this person is sent an SMS for urgent environmental items (expired, overdue, or a permit about to lapse). Needs a phone number on the account. */
  envAlertSms: boolean('env_alert_sms').notNull().default(true),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('user_email_uq').on(t.email), index('user_org_idx').on(t.orgId)]);

export const invites = pgTable('invites', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  email: text('email').notNull(),
  role: userRole('role').notNull(),
  tokenHash: text('token_hash').notNull(),
  invitedBy: uuid('invited_by').references(() => users.id, { onDelete: 'set null' }),
  expiresAt: tstz('expires_at').notNull(),
  acceptedAt: tstz('accepted_at'),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('invite_token_uq').on(t.tokenHash)]);

export const passwordResets = pgTable('password_resets', {
  id: id(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull(),
  expiresAt: tstz('expires_at').notNull(),
  usedAt: tstz('used_at'),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('reset_token_uq').on(t.tokenHash)]);

/** Append-only, hash-chained audit trail. Each row's hash covers the previous row's hash. */
export const auditLog = pgTable('audit_log', {
  seq: bigserial('seq', { mode: 'number' }).primaryKey(),
  ts: tstz('ts').notNull().defaultNow(),
  orgId: uuid('org_id'),
  userId: uuid('user_id'),
  action: text('action').notNull(),
  entity: text('entity').notNull(),
  entityId: text('entity_id'),
  detail: jsonb('detail').$type<Record<string, unknown>>().notNull().default({}),
  ip: text('ip'),
  prevHash: text('prev_hash').notNull(),
  hash: text('hash').notNull(),
}, (t) => [index('audit_org_idx').on(t.orgId, t.ts), index('audit_entity_idx').on(t.entity, t.entityId)]);

export const notifications = pgTable('notifications', {
  id: id(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
  orgId: uuid('org_id').references(() => organizations.id, { onDelete: 'cascade' }),
  kind: text('kind').notNull().default('info'),
  title: text('title').notNull(),
  body: text('body'),
  href: text('href'),
  readAt: tstz('read_at'),
  createdAt: createdAt(),
}, (t) => [index('notif_user_idx').on(t.userId, t.readAt)]);

export const integrations = pgTable('integrations', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  provider: text('provider').notNull(),
  enabled: boolean('enabled').notNull().default(false),
  config: jsonb('config').$type<Record<string, unknown>>().notNull().default({}),
  lastCheckedAt: tstz('last_checked_at'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [uniqueIndex('integration_uq').on(t.orgId, t.provider)]);

export const uploads = pgTable('uploads', {
  id: id(),
  orgId: uuid('org_id').references(() => organizations.id, { onDelete: 'set null' }),
  uploadedBy: uuid('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
  path: text('path').notNull(),
  mime: text('mime').notNull(),
  size: integer('size').notNull(),
  originalName: text('original_name').notNull(),
  entity: text('entity'),
  entityId: text('entity_id'),
  createdAt: createdAt(),
});

export const demoRequests = pgTable('demo_requests', {
  id: id(),
  firstName: text('first_name').notNull(),
  lastName: text('last_name').notNull(),
  email: text('email').notNull(),
  company: text('company').notNull(),
  role: text('role').notNull(),
  comments: text('comments'),
  status: text('status').notNull().default('new'),
  createdAt: createdAt(),
});

export const importJobs = pgTable('import_jobs', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  kind: text('kind').notNull(),
  filename: text('filename').notNull(),
  rowsTotal: integer('rows_total').notNull().default(0),
  rowsOk: integer('rows_ok').notNull().default(0),
  rowsFailed: integer('rows_failed').notNull().default(0),
  errors: jsonb('errors').$type<{ row: number; message: string }[]>().notNull().default([]),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
});

export const savedReports = pgTable('saved_reports', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  kind: text('kind').notNull(),
  title: text('title').notNull(),
  params: jsonb('params').$type<Record<string, unknown>>().notNull().default({}),
  summary: jsonb('summary').$type<Record<string, unknown>>().notNull().default({}),
  verifyToken: text('verify_token').notNull(),
  contentHash: text('content_hash').notNull(),
  generatedBy: uuid('generated_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('report_verify_uq').on(t.verifyToken)]);

export const pointsLedger = pgTable('points_ledger', {
  id: id(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  delta: integer('delta').notNull(),
  reason: text('reason').notNull(),
  refId: text('ref_id'),
  createdAt: createdAt(),
}, (t) => [index('points_user_idx').on(t.userId)]);
