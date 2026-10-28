import { pgTable, pgEnum, text, boolean, integer, jsonb, uuid, doublePrecision, index, uniqueIndex, primaryKey, date } from 'drizzle-orm/pg-core';
import { id, createdAt, updatedAt, tstz, kg, money } from './_helpers';
import { organizations, users, uploads } from './core';

export const wasteStream = pgEnum('waste_stream', ['recyclable', 'organic', 'general', 'hazardous', 'ewaste']);
export const collectionStatus = pgEnum('collection_status', ['collected', 'in_transit', 'received', 'processed', 'rejected']);
export const manifestStatus = pgEnum('manifest_status', ['draft', 'in_transit', 'delivered', 'verified', 'disputed', 'cancelled']);
export const facilityType = pgEnum('facility_type', ['recycling', 'compost', 'mrf', 'landfill', 'transfer', 'treatment']);

export const facilities = pgTable('facilities', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  type: facilityType('type').notNull(),
  name: text('name').notNull(),
  county: text('county'),
  address: text('address'),
  lat: doublePrecision('lat'),
  lon: doublePrecision('lon'),
  capacityKgPerDay: kg('capacity_kg_per_day'),
  totalCapacityTonnes: kg('total_capacity_tonnes'),
  usedCapacityTonnes: kg('used_capacity_tonnes'),
  licenseNo: text('license_no'),
  accepts: text('accepts').array().notNull().default([]),
  status: text('status').notNull().default('operational'),
  createdAt: createdAt(),
}, (t) => [index('facility_org_idx').on(t.orgId)]);

export const servicePlans = pgTable('service_plans', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  segment: text('segment').notNull().default('commercial'),
  priceKes: money('price_kes').notNull(),
  billing: text('billing').notNull().default('per month'),
  description: text('description'),
  features: text('features').array().notNull().default([]),
  active: boolean('active').notNull().default(true),
  createdAt: createdAt(),
});

export const clients = pgTable('clients', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  segment: text('segment').notNull().default('commercial'),
  planId: uuid('plan_id').references(() => servicePlans.id, { onDelete: 'set null' }),
  status: text('status').notNull().default('active'),
  location: text('location'),
  lat: doublePrecision('lat'),
  lon: doublePrecision('lon'),
  contactName: text('contact_name'),
  contactEmail: text('contact_email'),
  contactPhone: text('contact_phone'),
  portalUserId: uuid('portal_user_id').references(() => users.id, { onDelete: 'set null' }),
  loyaltyPoints: integer('loyalty_points').notNull().default(0),
  rating: integer('rating').notNull().default(0),
  signedOffAt: tstz('signed_off_at'),
  notes: text('notes'),
  createdAt: createdAt(),
}, (t) => [index('client_org_idx').on(t.orgId)]);

export const vehicles = pgTable('vehicles', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  reg: text('reg').notNull(),
  type: text('type').notNull().default('truck'),
  make: text('make'),
  model: text('model'),
  capacityKg: kg('capacity_kg').notNull().default(0),
  status: text('status').notNull().default('active'),
  odometerKm: integer('odometer_km').notNull().default(0),
  fuelPct: integer('fuel_pct').notNull().default(100),
  nemaPermitNo: text('nema_permit_no'),
  nemaPermitExpiry: date('nema_permit_expiry'),
  inspectionExpiry: date('inspection_expiry'),
  insuranceExpiry: date('insurance_expiry'),
  lat: doublePrecision('lat'),
  lon: doublePrecision('lon'),
  lastSeenAt: tstz('last_seen_at'),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('vehicle_reg_uq').on(t.orgId, t.reg)]);

export const vehicleExpenses = pgTable('vehicle_expenses', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  vehicleId: uuid('vehicle_id').notNull().references(() => vehicles.id, { onDelete: 'cascade' }),
  type: text('type').notNull(),
  amountKes: money('amount_kes').notNull(),
  litres: doublePrecision('litres'),
  odometerKm: integer('odometer_km'),
  spentOn: date('spent_on').notNull(),
  note: text('note'),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
}, (t) => [index('vexp_vehicle_idx').on(t.vehicleId, t.spentOn)]);

export const vehicleInspections = pgTable('vehicle_inspections', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  vehicleId: uuid('vehicle_id').notNull().references(() => vehicles.id, { onDelete: 'cascade' }),
  driverId: uuid('driver_id').references(() => users.id, { onDelete: 'set null' }),
  items: jsonb('items').$type<Record<string, boolean>>().notNull().default({}),
  passed: boolean('passed').notNull(),
  notes: text('notes'),
  createdAt: createdAt(),
});

export const zones = pgTable('zones', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  population: integer('population').notNull().default(0),
  areaKm2: doublePrecision('area_km2').notNull().default(0),
  lat: doublePrecision('lat'),
  lon: doublePrecision('lon'),
  radiusM: integer('radius_m').notNull().default(1500),
  createdAt: createdAt(),
});

export const routes = pgTable('routes', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  code: text('code').notNull(),
  name: text('name').notNull(),
  zoneId: uuid('zone_id').references(() => zones.id, { onDelete: 'set null' }),
  vehicleId: uuid('vehicle_id').references(() => vehicles.id, { onDelete: 'set null' }),
  driverId: uuid('driver_id').references(() => users.id, { onDelete: 'set null' }),
  loaderIds: uuid('loader_ids').array().notNull().default([]),
  plannedFor: date('planned_for').notNull(),
  status: text('status').notNull().default('planned'),
  goal: text('goal').notNull().default('shortest'),
  distanceKm: doublePrecision('distance_km'),
  durationMin: integer('duration_min'),
  baselineKm: doublePrecision('baseline_km'),
  startedAt: tstz('started_at'),
  completedAt: tstz('completed_at'),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('route_code_uq').on(t.orgId, t.code), index('route_date_idx').on(t.orgId, t.plannedFor)]);

export const routeStops = pgTable('route_stops', {
  id: id(),
  routeId: uuid('route_id').notNull().references(() => routes.id, { onDelete: 'cascade' }),
  seq: integer('seq').notNull(),
  clientId: uuid('client_id').references(() => clients.id, { onDelete: 'set null' }),
  binId: uuid('bin_id'),
  label: text('label').notNull(),
  lat: doublePrecision('lat').notNull(),
  lon: doublePrecision('lon').notNull(),
  estKg: kg('est_kg').notNull().default(0),
  status: text('status').notNull().default('pending'),
  etaAt: tstz('eta_at'),
  doneAt: tstz('done_at'),
}, (t) => [index('stop_route_idx').on(t.routeId, t.seq)]);

export const bins = pgTable('bins', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  code: text('code').notNull(),
  location: text('location').notNull(),
  lat: doublePrecision('lat').notNull(),
  lon: doublePrecision('lon').notNull(),
  stream: wasteStream('stream').notNull().default('general'),
  capacityKg: kg('capacity_kg').notNull().default(240),
  fillPct: integer('fill_pct').notNull().default(0),
  status: text('status').notNull().default('ok'),
  lastReadingAt: tstz('last_reading_at'),
  apiKeyHash: text('api_key_hash'),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('bin_code_uq').on(t.orgId, t.code)]);

export const binReadings = pgTable('bin_readings', {
  id: id(),
  binId: uuid('bin_id').notNull().references(() => bins.id, { onDelete: 'cascade' }),
  fillPct: integer('fill_pct').notNull(),
  batteryPct: integer('battery_pct'),
  at: tstz('at').notNull().defaultNow(),
}, (t) => [index('bin_reading_idx').on(t.binId, t.at)]);

/** A client asking for an extra or on-demand pickup from the portal. Operators schedule it onto a route. */
export const pickupRequests = pgTable('pickup_requests', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  clientId: uuid('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  requestedBy: uuid('requested_by').references(() => users.id, { onDelete: 'set null' }),
  preferredDate: date('preferred_date').notNull(),
  stream: wasteStream('stream').notNull().default('general'),
  estKg: kg('est_kg'),
  note: text('note'),
  status: text('status').notNull().default('requested'), // requested | scheduled | done | cancelled
  routeId: uuid('route_id').references(() => routes.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
}, (t) => [index('pickup_req_idx').on(t.orgId, t.status)]);

export const assets = pgTable('assets', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  category: text('category').notNull(),
  model: text('model'),
  serial: text('serial'),
  location: text('location'),
  department: text('department'),
  condition: text('condition').notNull().default('good'),
  status: text('status').notNull().default('available'),
  assignedTo: uuid('assigned_to').references(() => users.id, { onDelete: 'set null' }),
  qrToken: text('qr_token').notNull(),
  quantity: integer('quantity').notNull().default(1),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('asset_qr_uq').on(t.qrToken)]);

/** One row per physical pickup. clientRef makes offline sync idempotent. */
export const collections = pgTable('collections', {
  id: id(),
  code: text('code').notNull(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  clientId: uuid('client_id').references(() => clients.id, { onDelete: 'set null' }),
  sourceName: text('source_name'),
  collectorId: uuid('collector_id').references(() => users.id, { onDelete: 'set null' }),
  vehicleId: uuid('vehicle_id').references(() => vehicles.id, { onDelete: 'set null' }),
  routeStopId: uuid('route_stop_id'),
  stream: wasteStream('stream').notNull(),
  material: text('material'),
  weightKg: kg('weight_kg').notNull(),
  lat: doublePrecision('lat'),
  lon: doublePrecision('lon'),
  accuracyM: doublePrecision('accuracy_m'),
  collectedAt: tstz('collected_at').notNull(),
  syncedAt: tstz('synced_at').notNull().defaultNow(),
  clientRef: text('client_ref').notNull(),
  tagToken: text('tag_token').notNull(),
  status: collectionStatus('status').notNull().default('collected'),
  manifestId: uuid('manifest_id'),
  batchId: uuid('batch_id'),
  notes: text('notes'),
  photoUploadId: uuid('photo_upload_id').references(() => uploads.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex('collection_code_uq').on(t.code),
  uniqueIndex('collection_clientref_uq').on(t.orgId, t.clientRef),
  uniqueIndex('collection_tag_uq').on(t.tagToken),
  index('collection_org_time_idx').on(t.orgId, t.collectedAt),
  index('collection_manifest_idx').on(t.manifestId),
]);

export const manifests = pgTable('manifests', {
  id: id(),
  code: text('code').notNull(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  vehicleId: uuid('vehicle_id').references(() => vehicles.id, { onDelete: 'set null' }),
  vehicleReg: text('vehicle_reg'),
  driverId: uuid('driver_id').references(() => users.id, { onDelete: 'set null' }),
  driverName: text('driver_name'),
  transporterLicense: text('transporter_license'),
  originText: text('origin_text').notNull(),
  originLat: doublePrecision('origin_lat'),
  originLon: doublePrecision('origin_lon'),
  destinationFacilityId: uuid('destination_facility_id').notNull().references(() => facilities.id),
  stream: wasteStream('stream').notNull(),
  physicalNature: text('physical_nature').notNull().default('Loose solid waste'),
  containers: integer('containers').notNull().default(1),
  declaredKg: kg('declared_kg').notNull(),
  receivedKg: kg('received_kg'),
  hazardous: boolean('hazardous').notNull().default(false),
  status: manifestStatus('status').notNull().default('draft'),
  dispatchedAt: tstz('dispatched_at'),
  deliveredAt: tstz('delivered_at'),
  verifiedAt: tstz('verified_at'),
  carrierSignature: jsonb('carrier_signature').$type<Signature>(),
  disposerSignature: jsonb('disposer_signature').$type<Signature>(),
  generatorSignature: jsonb('generator_signature').$type<Signature>(),
  disputeReason: text('dispute_reason'),
  verifyToken: text('verify_token').notNull(),
  contentHash: text('content_hash'),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('manifest_code_uq').on(t.code), uniqueIndex('manifest_verify_uq').on(t.verifyToken), index('manifest_org_idx').on(t.orgId, t.createdAt), index('manifest_dest_idx').on(t.destinationFacilityId)]);

export type Signature = { name: string; userId?: string; at: string; hash: string };

export const weighbridgeTickets = pgTable('weighbridge_tickets', {
  id: id(),
  ticketNo: text('ticket_no').notNull(),
  facilityId: uuid('facility_id').notNull().references(() => facilities.id, { onDelete: 'cascade' }),
  manifestId: uuid('manifest_id').references(() => manifests.id, { onDelete: 'set null' }),
  vehicleReg: text('vehicle_reg').notNull(),
  carrierName: text('carrier_name'),
  wasteType: text('waste_type'),
  grossKg: kg('gross_kg').notNull(),
  tareKg: kg('tare_kg').notNull(),
  netKg: kg('net_kg').notNull(),
  operatorId: uuid('operator_id').references(() => users.id, { onDelete: 'set null' }),
  weighedAt: tstz('weighed_at').notNull().defaultNow(),
}, (t) => [uniqueIndex('wb_ticket_uq').on(t.ticketNo), index('wb_facility_idx').on(t.facilityId, t.weighedAt)]);

export const emissionFactors = pgTable('emission_factors', {
  id: id(),
  key: text('key').notNull(),
  label: text('label').notNull(),
  avoidedKgCo2ePerKg: doublePrecision('avoided_kg_co2e_per_kg').notNull(),
  yieldPct: doublePrecision('yield_pct').notNull().default(100),
  note: text('note'),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('ef_key_uq').on(t.key)]);

export const processingBatches = pgTable('processing_batches', {
  id: id(),
  code: text('code').notNull(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  facilityId: uuid('facility_id').notNull().references(() => facilities.id),
  manifestId: uuid('manifest_id').references(() => manifests.id, { onDelete: 'set null' }),
  supplierName: text('supplier_name'),
  stream: wasteStream('stream').notNull(),
  material: text('material').notNull(),
  receivedKg: kg('received_kg').notNull(),
  method: text('method').notNull(),
  outputProduct: text('output_product'),
  outputKg: kg('output_kg').notNull().default(0),
  residueKg: kg('residue_kg').notNull().default(0),
  residueReason: text('residue_reason'),
  energyKwh: doublePrecision('energy_kwh').notNull().default(0),
  diversionRate: doublePrecision('diversion_rate').notNull().default(0),
  co2eAvoidedKg: doublePrecision('co2e_avoided_kg').notNull().default(0),
  ecoGrade: text('eco_grade'),
  status: text('status').notNull().default('open'),
  processedBy: uuid('processed_by').references(() => users.id, { onDelete: 'set null' }),
  processedAt: tstz('processed_at'),
  verifiedBy: uuid('verified_by').references(() => users.id, { onDelete: 'set null' }),
  verifiedAt: tstz('verified_at'),
  verifyToken: text('verify_token').notNull(),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('batch_code_uq').on(t.code), uniqueIndex('batch_verify_uq').on(t.verifyToken), index('batch_org_idx').on(t.orgId, t.createdAt)]);

export const landfillReadings = pgTable('landfill_readings', {
  id: id(),
  facilityId: uuid('facility_id').notNull().references(() => facilities.id, { onDelete: 'cascade' }),
  kind: text('kind').notNull(),
  parameter: text('parameter').notNull(),
  value: doublePrecision('value').notNull(),
  unit: text('unit').notNull(),
  limitValue: doublePrecision('limit_value'),
  readAt: tstz('read_at').notNull().defaultNow(),
  recordedBy: uuid('recorded_by').references(() => users.id, { onDelete: 'set null' }),
}, (t) => [index('landfill_facility_idx').on(t.facilityId, t.readAt)]);

export const landfillLogs = pgTable('landfill_logs', {
  id: id(),
  facilityId: uuid('facility_id').notNull().references(() => facilities.id, { onDelete: 'cascade' }),
  kind: text('kind').notNull(),
  note: text('note').notNull(),
  loggedAt: tstz('logged_at').notNull().defaultNow(),
  loggedBy: uuid('logged_by').references(() => users.id, { onDelete: 'set null' }),
});

