import { pgTable, text, boolean, integer, jsonb, uuid, doublePrecision, index, uniqueIndex, date, numeric } from 'drizzle-orm/pg-core';
import { id, createdAt, tstz, kg, money } from './_helpers';
import { organizations, users } from './core';
import { clients, vehicles } from './waste';

// ───────── Finance ─────────
export const accounts = pgTable('accounts', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  code: text('code').notNull(),
  name: text('name').notNull(),
  type: text('type').notNull(), // asset | liability | equity | revenue | expense
  createdAt: createdAt(),
}, (t) => [uniqueIndex('account_code_uq').on(t.orgId, t.code)]);

export const journalEntries = pgTable('journal_entries', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  entryDate: date('entry_date').notNull(),
  memo: text('memo').notNull(),
  source: text('source').notNull().default('manual'),
  sourceId: text('source_id'),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
}, (t) => [index('je_org_date_idx').on(t.orgId, t.entryDate)]);

export const journalLines = pgTable('journal_lines', {
  id: id(),
  entryId: uuid('entry_id').notNull().references(() => journalEntries.id, { onDelete: 'cascade' }),
  accountId: uuid('account_id').notNull().references(() => accounts.id),
  debit: money('debit').notNull().default(0),
  credit: money('credit').notNull().default(0),
}, (t) => [index('jl_entry_idx').on(t.entryId), index('jl_account_idx').on(t.accountId)]);

export type InvoiceLine = { description: string; qty: number; unitPrice: number };

export const invoices = pgTable('invoices', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  number: text('number').notNull(),
  kind: text('kind').notNull().default('client'), // client | license_fee | epr_fee | penalty | marketplace
  clientId: uuid('client_id').references(() => clients.id, { onDelete: 'set null' }),
  payerOrgId: uuid('payer_org_id').references(() => organizations.id, { onDelete: 'set null' }),
  billToName: text('bill_to_name').notNull(),
  issueDate: date('issue_date').notNull(),
  dueDate: date('due_date').notNull(),
  status: text('status').notNull().default('sent'), // draft | sent | partially_paid | paid | void
  lines: jsonb('lines').$type<InvoiceLine[]>().notNull().default([]),
  subtotal: money('subtotal').notNull(),
  taxRatePct: numeric('tax_rate_pct', { precision: 5, scale: 2, mode: 'number' }).notNull().default(16),
  tax: money('tax').notNull().default(0),
  total: money('total').notNull(),
  amountPaid: money('amount_paid').notNull().default(0),
  notes: text('notes'),
  verifyToken: text('verify_token').notNull(),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('invoice_no_uq').on(t.orgId, t.number), uniqueIndex('invoice_verify_uq').on(t.verifyToken), index('invoice_client_idx').on(t.clientId)]);

export const payments = pgTable('payments', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  invoiceId: uuid('invoice_id').references(() => invoices.id, { onDelete: 'set null' }),
  orderId: uuid('order_id'),
  method: text('method').notNull(),
  amount: money('amount').notNull(),
  status: text('status').notNull().default('pending'), // pending | succeeded | failed
  phone: text('phone'),
  reference: text('reference'),
  mpesaCheckoutId: text('mpesa_checkout_id'),
  mpesaReceipt: text('mpesa_receipt'),
  failureReason: text('failure_reason'),
  rawCallback: jsonb('raw_callback'),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
  completedAt: tstz('completed_at'),
}, (t) => [index('payment_invoice_idx').on(t.invoiceId), uniqueIndex('payment_checkout_uq').on(t.mpesaCheckoutId)]);

export const vendors = pgTable('vendors', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  category: text('category').notNull().default('general'),
  kraPin: text('kra_pin'),
  phone: text('phone'),
  createdAt: createdAt(),
});

export const bills = pgTable('bills', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  vendorId: uuid('vendor_id').references(() => vendors.id, { onDelete: 'set null' }),
  vendorName: text('vendor_name').notNull(),
  number: text('number').notNull(),
  category: text('category').notNull().default('general'),
  vehicleId: uuid('vehicle_id').references(() => vehicles.id, { onDelete: 'set null' }),
  amount: money('amount').notNull(),
  dueDate: date('due_date').notNull(),
  status: text('status').notNull().default('pending'), // pending | approved_l1 | approved | paid | rejected
  approvals: jsonb('approvals').$type<{ level: number; by: string; name: string; at: string }[]>().notNull().default([]),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  paidAt: tstz('paid_at'),
  createdAt: createdAt(),
}, (t) => [index('bill_org_idx').on(t.orgId, t.status)]);

// ───────── HR ─────────
export const employees = pgTable('employees', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
  name: text('name').notNull(),
  jobTitle: text('job_title').notNull(),
  department: text('department').notNull().default('Operations'),
  contractType: text('contract_type').notNull().default('permanent'),
  grossSalaryKes: money('gross_salary_kes').notNull().default(0),
  status: text('status').notNull().default('active'),
  startDate: date('start_date').notNull(),
  phone: text('phone'),
  kraPin: text('kra_pin'),
  nssfNo: text('nssf_no'),
  shaNo: text('sha_no'),
  createdAt: createdAt(),
}, (t) => [index('emp_org_idx').on(t.orgId)]);

export const attendance = pgTable('attendance', {
  id: id(),
  employeeId: uuid('employee_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
  workDate: date('work_date').notNull(),
  clockIn: tstz('clock_in'),
  clockOut: tstz('clock_out'),
  lat: doublePrecision('lat'),
  lon: doublePrecision('lon'),
  method: text('method').notNull().default('app'),
}, (t) => [uniqueIndex('attendance_day_uq').on(t.employeeId, t.workDate)]);

export const leaveRequests = pgTable('leave_requests', {
  id: id(),
  employeeId: uuid('employee_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
  type: text('type').notNull().default('annual'),
  fromDate: date('from_date').notNull(),
  toDate: date('to_date').notNull(),
  reason: text('reason'),
  status: text('status').notNull().default('pending'),
  decidedBy: uuid('decided_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
});

export const salaryAdvances = pgTable('salary_advances', {
  id: id(),
  employeeId: uuid('employee_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
  amountKes: money('amount_kes').notNull(),
  kind: text('kind').notNull().default('advance'), // advance | expense
  reason: text('reason'),
  status: text('status').notNull().default('pending'),
  decidedBy: uuid('decided_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
});

export const hrRecords = pgTable('hr_records', {
  id: id(),
  employeeId: uuid('employee_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
  kind: text('kind').notNull(), // review | disciplinary
  rating: integer('rating'),
  note: text('note').notNull(),
  by: uuid('by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
});

export const jobPostings = pgTable('job_postings', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  department: text('department'),
  status: text('status').notNull().default('open'),
  createdAt: createdAt(),
});

export const candidates = pgTable('candidates', {
  id: id(),
  jobId: uuid('job_id').notNull().references(() => jobPostings.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  contact: text('contact'),
  stage: text('stage').notNull().default('applied'),
  createdAt: createdAt(),
});

export const payrollRuns = pgTable('payroll_runs', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  period: text('period').notNull(),
  status: text('status').notNull().default('draft'), // draft | approved | paid
  totalGross: money('total_gross').notNull().default(0),
  totalNet: money('total_net').notNull().default(0),
  approvedBy: uuid('approved_by').references(() => users.id, { onDelete: 'set null' }),
  approvedAt: tstz('approved_at'),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('payroll_period_uq').on(t.orgId, t.period)]);

export const payslips = pgTable('payslips', {
  id: id(),
  runId: uuid('run_id').notNull().references(() => payrollRuns.id, { onDelete: 'cascade' }),
  employeeId: uuid('employee_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
  gross: money('gross').notNull(),
  paye: money('paye').notNull(),
  nssf: money('nssf').notNull(),
  shif: money('shif').notNull(),
  housingLevy: money('housing_levy').notNull(),
  otherDeductions: money('other_deductions').notNull().default(0),
  net: money('net').notNull(),
  breakdown: jsonb('breakdown').$type<Record<string, number>>().notNull().default({}),
});

// ───────── Customer-facing ─────────
export const tickets = pgTable('tickets', {
  id: id(),
  code: text('code').notNull(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  clientId: uuid('client_id').references(() => clients.id, { onDelete: 'set null' }),
  requesterId: uuid('requester_id').references(() => users.id, { onDelete: 'set null' }),
  subject: text('subject').notNull(),
  category: text('category').notNull().default('general'),
  priority: text('priority').notNull().default('normal'),
  status: text('status').notNull().default('open'),
  assigneeId: uuid('assignee_id').references(() => users.id, { onDelete: 'set null' }),
  rating: integer('rating'),
  firstResponseAt: tstz('first_response_at'),
  resolvedAt: tstz('resolved_at'),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('ticket_code_uq').on(t.code), index('ticket_org_idx').on(t.orgId, t.status)]);

export const ticketMessages = pgTable('ticket_messages', {
  id: id(),
  ticketId: uuid('ticket_id').notNull().references(() => tickets.id, { onDelete: 'cascade' }),
  authorId: uuid('author_id').references(() => users.id, { onDelete: 'set null' }),
  authorType: text('author_type').notNull().default('agent'),
  body: text('body').notNull(),
  internal: boolean('internal').notNull().default(false),
  createdAt: createdAt(),
});

export const broadcasts = pgTable('broadcasts', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  type: text('type').notNull(),
  audience: text('audience').notNull(),
  channel: text('channel').notNull().default('in_app'),
  subject: text('subject').notNull(),
  body: text('body').notNull(),
  status: text('status').notNull().default('sent'),
  recipients: integer('recipients').notNull().default(0),
  delivered: integer('delivered').notNull().default(0),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  sentAt: tstz('sent_at'),
  createdAt: createdAt(),
});

export const messageOutbox = pgTable('message_outbox', {
  id: id(),
  orgId: uuid('org_id').references(() => organizations.id, { onDelete: 'cascade' }),
  channel: text('channel').notNull(),
  toAddress: text('to_address').notNull(),
  body: text('body').notNull(),
  status: text('status').notNull().default('queued'),
  provider: text('provider'),
  providerId: text('provider_id'),
  error: text('error'),
  broadcastId: uuid('broadcast_id').references(() => broadcasts.id, { onDelete: 'set null' }),
  /** What the provider charged, as it reported it (for example "KES 0.8000"). */
  cost: text('cost'),
  /** The provider's own status word, kept so a delivery report can be read exactly as sent. */
  providerStatus: text('provider_status'),
  createdAt: createdAt(),
  sentAt: tstz('sent_at'),
  deliveredAt: tstz('delivered_at'),
}, (t) => [index('outbox_status_idx').on(t.status), index('outbox_provider_idx').on(t.providerId)]);

export const listings = pgTable('listings', {
  id: id(),
  sellerOrgId: uuid('seller_org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  category: text('category').notNull(),
  grade: text('grade'),
  pricePerTonneKes: money('price_per_tonne_kes').notNull(),
  quantityTonnes: kg('quantity_tonnes').notNull(),
  location: text('location'),
  description: text('description'),
  status: text('status').notNull().default('active'),
  createdAt: createdAt(),
}, (t) => [index('listing_status_idx').on(t.status, t.category)]);

export const orders = pgTable('orders', {
  id: id(),
  code: text('code').notNull(),
  listingId: uuid('listing_id').notNull().references(() => listings.id),
  buyerOrgId: uuid('buyer_org_id').references(() => organizations.id, { onDelete: 'set null' }),
  buyerUserId: uuid('buyer_user_id').references(() => users.id, { onDelete: 'set null' }),
  quantityTonnes: kg('quantity_tonnes').notNull(),
  delivery: text('delivery').notNull().default('self_collect'),
  address: text('address'),
  contactName: text('contact_name').notNull(),
  contactPhone: text('contact_phone').notNull(),
  contactEmail: text('contact_email'),
  total: money('total').notNull(),
  status: text('status').notNull().default('pending_payment'),
  invoiceId: uuid('invoice_id').references(() => invoices.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('order_code_uq').on(t.code)]);

export const tasks = pgTable('tasks', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  description: text('description'),
  assigneeId: uuid('assignee_id').references(() => users.id, { onDelete: 'set null' }),
  status: text('status').notNull().default('todo'),
  priority: text('priority').notNull().default('normal'),
  dueDate: date('due_date'),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
}, (t) => [index('task_org_idx').on(t.orgId, t.status)]);
