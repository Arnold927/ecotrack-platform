export const ROLES = [
  'administrator', 'fleet_manager', 'accountant', 'client_manager', 'waste_recycler', 'waste_collector',
  'municipality', 'nema_officer', 'producer', 'ngo_partner', 'funder', 'client_user', 'community_user', 'platform_admin',
  'env_manager', 'consultant', 'verifier',
] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABEL: Record<Role, string> = {
  administrator: 'Administrator',
  fleet_manager: 'Fleet manager',
  accountant: 'Accountant',
  client_manager: 'Client manager',
  waste_recycler: 'Recycler staff',
  waste_collector: 'Collector / driver',
  municipality: 'Municipal officer',
  nema_officer: 'NEMA officer',
  producer: 'Producer (EPR)',
  ngo_partner: 'NGO / CBO partner',
  funder: 'Funder',
  client_user: 'Client',
  community_user: 'Resident',
  platform_admin: 'Platform admin',
  env_manager: 'Environmental manager',
  consultant: 'Environmental consultant',
  verifier: 'Independent verifier',
};

export const ORG_TYPES = ['operator', 'recycler', 'municipality', 'regulator', 'producer', 'pro', 'ngo', 'cbo', 'funder', 'business', 'consultant', 'verifier'] as const;
export type OrgType = (typeof ORG_TYPES)[number];

const ALL = [...ROLES] as Role[];
/** Roles that only work with environmental records, never with a waste operation's own books, fleet or people. */
const ENV_ONLY: Role[] = ['env_manager', 'consultant', 'verifier'];
const OPS_ADMIN: Role[] = ['administrator', 'platform_admin'];

/** Permission → roles allowed. Modules are listed in nav.ts; these govern server-side writes and reads. */
export const PERMISSIONS = {
  // chain of custody
  'collections:read': ['administrator', 'fleet_manager', 'client_manager', 'waste_collector', 'waste_recycler', 'municipality', 'nema_officer', 'funder', 'platform_admin'],
  'collections:write': ['administrator', 'waste_collector', 'fleet_manager', 'platform_admin'],
  'manifests:read': ['administrator', 'fleet_manager', 'waste_collector', 'waste_recycler', 'municipality', 'nema_officer', 'funder', 'platform_admin'],
  'manifests:write': ['administrator', 'fleet_manager', 'waste_collector', 'platform_admin'],
  'manifests:receive': ['administrator', 'waste_recycler', 'municipality', 'platform_admin'],
  'processing:read': ['administrator', 'waste_recycler', 'municipality', 'nema_officer', 'funder', 'producer', 'platform_admin'],
  'processing:write': ['administrator', 'waste_recycler', 'platform_admin'],
  'processing:verify': ['nema_officer', 'municipality', 'platform_admin'],
  'facilities:read': ALL.filter((r) => r !== 'client_user' && r !== 'community_user' && !ENV_ONLY.includes(r)),
  'facilities:write': ['administrator', 'waste_recycler', 'platform_admin'],
  'landfill:read': ['municipality', 'nema_officer', 'platform_admin'],
  'landfill:write': ['municipality', 'platform_admin'],
  // regulator
  'licensing:read': ['administrator', 'waste_recycler', 'waste_collector', 'fleet_manager', 'municipality', 'nema_officer', 'platform_admin'],
  'licensing:apply': ['administrator', 'platform_admin'],
  'licensing:decide': ['nema_officer', 'platform_admin'],
  'inspections:manage': ['nema_officer', 'municipality', 'platform_admin'],
  'enforcement:manage': ['nema_officer', 'platform_admin'],
  'municipal:manage': ['municipality', 'platform_admin'],
  'compliance:read': ['administrator', 'waste_recycler', 'fleet_manager', 'platform_admin'],
  'regulator:config': ['nema_officer', 'platform_admin'],
  // EPR
  'epr:producer': ['producer', 'administrator', 'platform_admin'],
  'epr:regulate': ['nema_officer', 'platform_admin'],
  'epr:read': ['administrator', 'producer', 'nema_officer', 'waste_recycler', 'municipality', 'funder', 'ngo_partner', 'platform_admin'],
  'credits:trade': ['administrator', 'waste_recycler', 'producer', 'platform_admin'],
  'informal:manage': ['administrator', 'ngo_partner', 'waste_recycler', 'nema_officer', 'platform_admin'],
  'partners:manage': ['producer', 'ngo_partner', 'nema_officer', 'administrator', 'platform_admin'],
  // business
  'clients:read': ['administrator', 'client_manager', 'accountant', 'platform_admin'],
  'clients:write': ['administrator', 'client_manager', 'platform_admin'],
  'fleet:read': ['administrator', 'fleet_manager', 'municipality', 'platform_admin'],
  /** Open the Routes screens. Fleet managers see every route; a collector sees, starts and works through only the routes assigned to them. */
  'routes:read': ['administrator', 'fleet_manager', 'municipality', 'platform_admin', 'waste_collector'],
  'fleet:write': ['administrator', 'fleet_manager', 'platform_admin'],
  'hr:read': ['administrator', 'fleet_manager', 'accountant', 'platform_admin'],
  'hr:write': ['administrator', 'accountant', 'platform_admin'],
  'self:hr': ALL.filter((r) => !['client_user', 'community_user', 'platform_admin', ...ENV_ONLY].includes(r)),
  'finance:read': ['administrator', 'accountant', 'platform_admin'],
  'finance:write': ['administrator', 'accountant', 'platform_admin'],
  'finance:review': ['administrator', 'fleet_manager', 'platform_admin'],
  'finance:approve': ['administrator', 'platform_admin'],
  'support:manage': ['administrator', 'client_manager', 'platform_admin'],
  'marketing:manage': ['administrator', 'client_manager', 'platform_admin'],
  'inventory:manage': ['administrator', 'fleet_manager', 'platform_admin'],
  'tasks:manage': ['administrator', 'fleet_manager', 'accountant', 'client_manager', 'waste_recycler', 'platform_admin'],
  'marketplace:browse': ALL.filter((r) => !['client_user', 'community_user', ...ENV_ONLY].includes(r)),
  'marketplace:sell': ['administrator', 'waste_recycler', 'ngo_partner', 'platform_admin'],
  'reports:generate': ['administrator', 'accountant', 'waste_recycler', 'municipality', 'nema_officer', 'producer', 'funder', 'ngo_partner', 'env_manager', 'consultant', 'platform_admin'],
  'ai:use': ['administrator', 'fleet_manager', 'municipality', 'nema_officer', 'waste_recycler', 'producer', 'ngo_partner', 'funder', 'platform_admin'],
  'ratings:read': ['administrator', 'fleet_manager', 'waste_recycler', 'municipality', 'nema_officer', 'funder', 'producer', 'ngo_partner', 'platform_admin'],
  'ratings:issue': ['administrator'],
  'analytics:read': ['administrator', 'fleet_manager', 'municipality', 'nema_officer', 'funder', 'waste_recycler', 'platform_admin'],
  'citizen:report': ['community_user', 'client_user', 'administrator', 'client_manager', 'municipality', 'platform_admin'],
  'citizen:triage': ['municipality', 'platform_admin'],
  'users:manage': [...OPS_ADMIN, 'env_manager', 'consultant', 'verifier'],
  'settings:manage': OPS_ADMIN,
  'integrations:manage': OPS_ADMIN,
  'import:run': OPS_ADMIN,
  'audit:read': ['administrator', 'nema_officer', 'municipality', 'env_manager', 'consultant', 'verifier', 'platform_admin'],
  // environment, carbon, biodiversity and the management system: for any organisation that measures its own footprint, and for consultants working on a client's behalf
  'env:read': ['administrator', 'env_manager', 'consultant', 'verifier', 'platform_admin'],
  'env:write': ['administrator', 'env_manager', 'consultant', 'platform_admin'],
  'consultancy:manage': ['consultant', 'platform_admin'],
  /** Open a linked client's records: a consultancy to work in them, a verifier to read them. */
  'clients:open': ['consultant', 'verifier', 'platform_admin'],
  /** The organisation approves its own report before an outside verifier is asked to check it. */
  'signoff:approve': ['administrator', 'env_manager', 'platform_admin'],
  'signoff:verify': ['verifier', 'platform_admin'],
  /** Confirm or correct the weight of waste a business says it handed over. */
  'handovers:confirm': ['administrator', 'waste_recycler', 'platform_admin'],
  'consultancy:share': ['administrator', 'env_manager', 'platform_admin'],
  'portal:client': ['client_user'],
  /** See and pay the invoices addressed to your organisation: licence fees, EPR fees, penalties, marketplace orders. */
  'fees:read': ['administrator', 'accountant', 'producer', 'waste_recycler', 'ngo_partner'],
  'platform:manage': ['platform_admin'],
} as const satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof PERMISSIONS;

export function can(role: Role, perm: Permission): boolean {
  return (PERMISSIONS[perm] as readonly Role[]).includes(role);
}

/** Roles that may read across tenants for regulatory purposes. */
export const GLOBAL_READ_ROLES: Role[] = ['nema_officer', 'platform_admin'];

/** Roles an org admin may assign, by org type. */
export const ASSIGNABLE_ROLES: Record<OrgType, Role[]> = {
  operator: ['administrator', 'fleet_manager', 'accountant', 'client_manager', 'waste_collector', 'client_user'],
  recycler: ['administrator', 'waste_recycler', 'accountant'],
  municipality: ['municipality'],
  regulator: ['nema_officer'],
  producer: ['producer'],
  pro: ['producer'],
  ngo: ['ngo_partner'],
  cbo: ['ngo_partner'],
  funder: ['funder'],
  business: ['env_manager'],
  consultant: ['consultant'],
  verifier: ['verifier'],
};
