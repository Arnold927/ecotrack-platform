import { date, doublePrecision, index, integer, jsonb, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { createdAt, id } from './_helpers';
import { organizations, users } from './core';

/**
 * Weights for the eco rating and ESG score. Append-only: a change adds a new version, so a certificate that says
 * "method v3" can always be checked against the weights that were in force. No rows means the built-in defaults (version 1).
 */
export const ratingRules = pgTable('rating_rules', {
  version: integer('version').primaryKey(),
  eco: jsonb('eco').$type<Record<string, number>>().notNull(),
  esg: jsonb('esg').$type<Record<'E' | 'S' | 'G', Record<string, number>>>().notNull(),
  pillars: jsonb('pillars').$type<Record<'E' | 'S' | 'G', number>>().notNull(),
  note: text('note'),
  changedBy: uuid('changed_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
});

/** One row per organisation, day and period. 'recorded' rows were taken on the day; 'reconstructed' rows were rebuilt later from time-stamped records. */
export const ratingSnapshots = pgTable('rating_snapshots', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  takenOn: date('taken_on').notNull(),
  days: integer('days').notNull(),
  source: text('source').notNull().default('recorded'),
  methodVersion: integer('method_version').notNull(),
  ecoScore: doublePrecision('eco_score'),
  ecoCoverage: doublePrecision('eco_coverage').notNull(),
  esgScore: doublePrecision('esg_score'),
  esgCoverage: doublePrecision('esg_coverage').notNull(),
  eScore: doublePrecision('e_score'),
  sScore: doublePrecision('s_score'),
  gScore: doublePrecision('g_score'),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('rating_snap_uq').on(t.orgId, t.takenOn, t.days), index('rating_snap_org_idx').on(t.orgId, t.takenOn)]);
