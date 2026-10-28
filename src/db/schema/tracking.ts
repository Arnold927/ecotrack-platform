import { bigint, boolean, doublePrecision, index, integer, pgTable, real, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { createdAt, id, tstz } from './_helpers';
import { organizations } from './core';
import { vehicles } from './waste';

/** A tracker fitted to a vehicle. It identifies itself with a key; only the key's hash is stored. */
export const vehicleDevices = pgTable('vehicle_devices', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  vehicleId: uuid('vehicle_id').notNull().references(() => vehicles.id, { onDelete: 'cascade' }),
  /** The tracker's own identity as it will send it, for example its terminal number or IMEI. */
  code: text('code').notNull(),
  apiKeyHash: text('api_key_hash').notNull(),
  status: text('status').notNull().default('active'),
  lastSeenAt: tstz('last_seen_at'),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex('vdev_org_code_uq').on(t.orgId, t.code),
  uniqueIndex('vdev_key_uq').on(t.apiKeyHash),
  index('vdev_vehicle_idx').on(t.vehicleId),
]);

/** One row per position fix. The pair (vehicle, time) is unique, so a tracker that resends is harmless. */
export const vehiclePositions = pgTable('vehicle_positions', {
  id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  vehicleId: uuid('vehicle_id').notNull().references(() => vehicles.id, { onDelete: 'cascade' }),
  at: tstz('at').notNull(),
  lat: doublePrecision('lat').notNull(),
  lon: doublePrecision('lon').notNull(),
  speedKmh: real('speed_kmh'),
  heading: integer('heading'),
  /** Engine on or off, when the tracker reports it. */
  ignition: boolean('ignition'),
  /** 'device' for a tracker, 'phone' for a driver's phone. */
  source: text('source').notNull().default('device'),
}, (t) => [uniqueIndex('vpos_vehicle_at_uq').on(t.vehicleId, t.at)]);

/** A named circle on the map: a depot, a dumpsite or any place worth timing a visit to. */
export const geofences = pgTable('geofences', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  kind: text('kind').notNull().default('depot'),
  lat: doublePrecision('lat').notNull(),
  lon: doublePrecision('lon').notNull(),
  radiusM: integer('radius_m').notNull().default(200),
  createdAt: createdAt(),
}, (t) => [index('geofence_org_idx').on(t.orgId)]);
