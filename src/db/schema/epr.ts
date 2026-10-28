import { sql } from 'drizzle-orm';
import { pgTable, text, boolean, integer, jsonb, uuid, doublePrecision, index, uniqueIndex, date } from 'drizzle-orm/pg-core';
import { id, createdAt, tstz, kg, money } from './_helpers';
import { organizations, users } from './core';
import { facilities, processingBatches } from './waste';

export const pros = pgTable('pros', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  wasteStreams: text('waste_streams').array().notNull().default([]),
  status: text('status').notNull().default('pending'),
  createdAt: createdAt(),
});

export const producers = pgTable('producers', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  brands: text('brands').array().notNull().default([]),
  category: text('category'),
  proId: uuid('pro_id').references(() => pros.id, { onDelete: 'set null' }),
  status: text('status').notNull().default('pending'),
  registeredAt: tstz('registered_at'),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('producer_org_uq').on(t.orgId)]);

export const eprProducts = pgTable('epr_products', {
  id: id(),
  producerId: uuid('producer_id').notNull().references(() => producers.id, { onDelete: 'cascade' }),
  sku: text('sku').notNull(),
  name: text('name').notNull(),
  material: text('material').notNull(),
  hsCode: text('hs_code'),
  packagingType: text('packaging_type'),
  recyclabilityScore: integer('recyclability_score').notNull().default(0),
  annualVolumeKg: kg('annual_volume_kg').notNull().default(0),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('eprprod_sku_uq').on(t.producerId, t.sku)]);

export const eprDeclarations = pgTable('epr_declarations', {
  id: id(),
  producerId: uuid('producer_id').notNull().references(() => producers.id, { onDelete: 'cascade' }),
  period: text('period').notNull(),
  status: text('status').notNull().default('draft'),
  lines: jsonb('lines').$type<import('@/domain/epr').DeclarationDetail>().notNull().default(sql`'[]'::jsonb`),
  feeKes: money('fee_kes').notNull().default(0),
  invoiceId: uuid('invoice_id'),
  reviewNote: text('review_note'),
  reviewedBy: uuid('reviewed_by').references(() => users.id, { onDelete: 'set null' }),
  submittedAt: tstz('submitted_at'),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('decl_period_uq').on(t.producerId, t.period).where(sql`${t.status} in ('submitted','approved')`)]);

export const eprFeeRates = pgTable('epr_fee_rates', {
  id: id(),
  material: text('material').notNull(),
  ratePerTonneKes: money('rate_per_tonne_kes').notNull(),
  targetRecoveryPct: integer('target_recovery_pct').notNull().default(0),
  note: text('note'),
  updatedAt: tstz('updated_at').notNull().defaultNow(),
}, (t) => [uniqueIndex('epr_rate_material_uq').on(t.material)]);

/**
 * How the EPR fee is worked out. One row for the whole scheme, set by the regulator.
 * basis 'shortfall' = pay or prove (fee on the part of each material's recovery target not covered); 'placed' = a fee on every tonne placed on the market.
 */
export const eprPolicy = pgTable('epr_policy', {
  id: id(),
  singleton: boolean('singleton').notNull().default(true),
  basis: text('basis').notNull().default('shortfall'),
  creditsOffset: boolean('credits_offset').notNull().default(true),
  exemptBelowTonnes: doublePrecision('exempt_below_tonnes').notNull().default(0),
  minimumFeeKes: money('minimum_fee_kes').notNull().default(0),
  updatedAt: tstz('updated_at').notNull().defaultNow(),
  updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
}, (t) => [uniqueIndex('epr_policy_singleton_uq').on(t.singleton)]);

/** One credit = one tonne of verified recovery (configurable). Only minted from verified processing batches. */
export const recoveryCredits = pgTable('recovery_credits', {
  id: id(),
  serial: text('serial').notNull(),
  recyclerOrgId: uuid('recycler_org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  batchId: uuid('batch_id').notNull().references(() => processingBatches.id),
  material: text('material').notNull(),
  tonnes: kg('tonnes').notNull(),
  ownerOrgId: uuid('owner_org_id').notNull().references(() => organizations.id),
  status: text('status').notNull().default('issued'),
  redeemedByProducerId: uuid('redeemed_by_producer_id').references(() => producers.id, { onDelete: 'set null' }),
  redeemedAt: tstz('redeemed_at'),
  priceKes: money('price_kes'),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('credit_serial_uq').on(t.serial), uniqueIndex('credit_batch_uq').on(t.batchId), index('credit_owner_idx').on(t.ownerOrgId, t.status)]);

export const creditTransactions = pgTable('credit_transactions', {
  id: id(),
  creditId: uuid('credit_id').notNull().references(() => recoveryCredits.id, { onDelete: 'cascade' }),
  type: text('type').notNull(),
  fromOrgId: uuid('from_org_id').references(() => organizations.id, { onDelete: 'set null' }),
  toOrgId: uuid('to_org_id').references(() => organizations.id, { onDelete: 'set null' }),
  priceKes: money('price_kes'),
  createdAt: createdAt(),
});

export const fundAllocations = pgTable('fund_allocations', {
  id: id(),
  category: text('category').notNull(),
  sharePct: integer('share_pct').notNull(),
  note: text('note'),
});

export const informalCollectors = pgTable('informal_collectors', {
  id: id(),
  cboId: uuid('cbo_id').references(() => organizations.id, { onDelete: 'set null' }),
  name: text('name').notNull(),
  phone: text('phone').notNull(),
  type: text('type').notNull().default('individual'),
  location: text('location'),
  lat: doublePrecision('lat'),
  lon: doublePrecision('lon'),
  status: text('status').notNull().default('active'),
  points: integer('points').notNull().default(0),
  registeredBy: uuid('registered_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('informal_phone_uq').on(t.phone)]);

export const informalSubmissions = pgTable('informal_submissions', {
  id: id(),
  collectorId: uuid('collector_id').notNull().references(() => informalCollectors.id, { onDelete: 'cascade' }),
  facilityId: uuid('facility_id').references(() => facilities.id, { onDelete: 'set null' }),
  material: text('material').notNull(),
  weightKg: kg('weight_kg').notNull(),
  status: text('status').notNull().default('pending'),
  pointsAwarded: integer('points_awarded').notNull().default(0),
  payoutKes: money('payout_kes').notNull().default(0),
  verifiedBy: uuid('verified_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
}, (t) => [index('informal_sub_idx').on(t.collectorId, t.createdAt)]);

export const rewardCatalog = pgTable('reward_catalog', {
  id: id(),
  name: text('name').notNull(),
  pointsCost: integer('points_cost').notNull(),
  kesValue: money('kes_value').notNull().default(0),
  active: boolean('active').notNull().default(true),
});

export const rewardRedemptions = pgTable('reward_redemptions', {
  id: id(),
  collectorId: uuid('collector_id').notNull().references(() => informalCollectors.id, { onDelete: 'cascade' }),
  rewardId: uuid('reward_id').notNull().references(() => rewardCatalog.id),
  status: text('status').notNull().default('pending'),
  mpesaRef: text('mpesa_ref'),
  createdAt: createdAt(),
});

export const partnerOpportunities = pgTable('partner_opportunities', {
  id: id(),
  producerOrgId: uuid('producer_org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  description: text('description').notNull(),
  status: text('status').notNull().default('open'),
  createdAt: createdAt(),
});

export const partnerApplications = pgTable('partner_applications', {
  id: id(),
  opportunityId: uuid('opportunity_id').references(() => partnerOpportunities.id, { onDelete: 'cascade' }),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  kind: text('kind').notNull().default('opportunity'),
  supportType: text('support_type'),
  message: text('message'),
  status: text('status').notNull().default('submitted'),
  createdAt: createdAt(),
});
