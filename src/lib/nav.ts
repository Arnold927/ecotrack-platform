import {
  LayoutDashboard, Truck, ScanLine, ClipboardList, Scale, Factory, Building2, Route as RouteIcon, Car, Trash2,
  Stamp, ShieldCheck, Gavel, Mountain, Landmark, Megaphone, Recycle, Coins, HandCoins, Users2, Handshake, Globe2, Gift,
  Users, Receipt, BookOpen, UserCog, Banknote, Boxes, LifeBuoy, Mail, Store, LineChart, FileText, Settings, Plug, Upload, ScrollText,
  ClipboardCheck, Leaf, Award, Home, Camera, BadgeCheck, FileBarChart, CalendarClock, Wallet, Clock, ListChecks, Inbox, MapPinned, Activity, Warehouse,
  Droplets, Gauge, Target, Footprints, Sprout, ShieldAlert, Paperclip, Briefcase, KeyRound, TriangleAlert, FolderOpen, GraduationCap, Palette, PackageCheck, SearchCheck,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { can, type OrgType, type Permission, type Role } from '@/server/rbac';

export type NavItem = { href: string; label: string; icon: LucideIcon; perm?: Permission; roles?: Role[]; orgs?: OrgType[] };
export type NavGroup = { label: string; items: NavItem[] };

/** Organisation types that existed before the environment modules. The old Overview page is theirs; the new ones start at Environment. */
const OLD_ORGS: OrgType[] = ['operator', 'recycler', 'municipality', 'regulator', 'producer', 'pro', 'ngo', 'cbo', 'funder'];
const ENV_ORGS: OrgType[] = ['operator', 'recycler', 'business', 'consultant', 'verifier'];

export const NAV: NavGroup[] = [
  { label: 'Overview', items: [{ href: '/overview', label: 'Overview', icon: LayoutDashboard, orgs: OLD_ORGS }, { href: '/hr/me', label: 'My time and pay', icon: Clock, perm: 'self:hr', orgs: ['operator', 'recycler'] }] },
  {
    label: 'Consultancy',
    items: [
      { href: '/consultancy', label: 'Clients', icon: Briefcase, perm: 'consultancy:manage', orgs: ['consultant'] },
      { href: '/consultancy/branding', label: 'Report branding', icon: Palette, perm: 'consultancy:manage', orgs: ['consultant'] },
    ],
  },
  {
    label: 'Verification',
    items: [
      { href: '/verification', label: 'Reports to verify', icon: SearchCheck, perm: 'signoff:verify', orgs: ['verifier'] },
    ],
  },
  {
    label: 'Environment',
    items: [
      { href: '/environment', label: 'Environment overview', icon: Droplets, perm: 'env:read', orgs: ENV_ORGS },
      { href: '/environment/data', label: 'Meters and readings', icon: Gauge, perm: 'env:read', orgs: ENV_ORGS },
      { href: '/environment/targets', label: 'Targets', icon: Target, perm: 'env:read', orgs: ENV_ORGS },
      { href: '/footprint', label: 'Carbon footprint', icon: Footprints, perm: 'env:read', orgs: ENV_ORGS },
      { href: '/biodiversity', label: 'Biodiversity', icon: Sprout, perm: 'env:read', orgs: ENV_ORGS },
      { href: '/environment/handovers', label: 'Waste handovers', icon: PackageCheck, perm: 'env:read', orgs: ['business', 'operator', 'recycler', 'consultant', 'verifier'] },
      { href: '/environment/evidence', label: 'Evidence files', icon: Paperclip, perm: 'env:read', orgs: ENV_ORGS },
      { href: '/environment/access', label: 'Consultant access', icon: KeyRound, perm: 'consultancy:share', orgs: ['operator', 'recycler', 'business'] },
    ],
  },
  {
    label: 'Management system',
    items: [
      { href: '/ems', label: 'Aspects, audits, objectives', icon: ShieldAlert, perm: 'env:read', orgs: ENV_ORGS },
      { href: '/ems/legal', label: 'Legal requirements', icon: Gavel, perm: 'env:read', orgs: ENV_ORGS },
      { href: '/ems/risks', label: 'Risks and opportunities', icon: TriangleAlert, perm: 'env:read', orgs: ENV_ORGS },
      { href: '/ems/documents', label: 'Documents', icon: FolderOpen, perm: 'env:read', orgs: ENV_ORGS },
      { href: '/ems/readiness', label: 'Training and drills', icon: GraduationCap, perm: 'env:read', orgs: ENV_ORGS },
    ],
  },
  {
    label: 'Chain of custody',
    items: [
      { href: '/collect', label: 'Collect', icon: ScanLine, perm: 'collections:write', orgs: ['operator'] },
      { href: '/collections', label: 'Collections', icon: Truck, perm: 'collections:read', orgs: ['operator', 'municipality', 'regulator', 'funder'] },
      { href: '/manifests', label: 'Manifests', icon: ClipboardList, perm: 'manifests:read', orgs: ['operator', 'recycler', 'municipality', 'regulator', 'funder'] },
      { href: '/receiving', label: 'Receiving', icon: Scale, perm: 'manifests:receive', orgs: ['recycler', 'municipality'] },
      { href: '/processing', label: 'Processing', icon: Factory, perm: 'processing:read', orgs: ['recycler', 'municipality', 'regulator', 'funder', 'producer', 'pro'] },
      { href: '/handovers', label: 'Handovers to confirm', icon: Scale, perm: 'handovers:confirm', orgs: ['operator', 'recycler'] },
      { href: '/facilities', label: 'Facilities', icon: Building2, perm: 'facilities:read' },
    ],
  },
  {
    label: 'Fleet',
    items: [
      { href: '/routes', label: 'Routes', icon: RouteIcon, perm: 'routes:read', orgs: ['operator', 'municipality'] },
      { href: '/fleet', label: 'Vehicles', icon: Car, perm: 'fleet:read', orgs: ['operator', 'municipality'] },
      { href: '/fleet/live', label: 'Live map', icon: MapPinned, perm: 'fleet:read', orgs: ['operator', 'municipality'] },
      { href: '/fleet/reports', label: 'Vehicle activity', icon: Activity, perm: 'fleet:read', orgs: ['operator', 'municipality'] },
      { href: '/fleet/places', label: 'Depots and dumpsites', icon: Warehouse, perm: 'fleet:read', orgs: ['operator', 'municipality'] },
      { href: '/bins', label: 'Smart bins', icon: Trash2, perm: 'fleet:read', orgs: ['operator', 'municipality'] },
    ],
  },
  {
    label: 'Regulation',
    items: [
      { href: '/municipal', label: 'City control room', icon: Landmark, perm: 'municipal:manage' },
      { href: '/compliance', label: 'Compliance', icon: ClipboardCheck, perm: 'compliance:read', orgs: ['operator', 'recycler'] },
      { href: '/licensing', label: 'Licensing', icon: Stamp, perm: 'licensing:read', orgs: ['operator', 'recycler', 'regulator'] },
      { href: '/inspections', label: 'Inspections', icon: ShieldCheck, perm: 'inspections:manage' },
      { href: '/enforcement', label: 'Enforcement', icon: Gavel, perm: 'enforcement:manage' },
      { href: '/landfill', label: 'Landfill', icon: Mountain, perm: 'landfill:read' },
      { href: '/citizen-reports', label: 'Citizen reports', icon: Megaphone, perm: 'citizen:triage' },
    ],
  },
  {
    label: 'EPR and impact',
    items: [
      { href: '/epr', label: 'Producer duties', icon: Recycle, perm: 'epr:producer', orgs: ['producer', 'pro'] },
      { href: '/epr/oversight', label: 'EPR oversight', icon: BadgeCheck, perm: 'epr:regulate', orgs: ['regulator'] },
      { href: '/epr/credits', label: 'Recovery credits', icon: Coins, perm: 'credits:trade', orgs: ['recycler', 'producer', 'pro'] },
      { href: '/epr/fund', label: 'Fund allocation', icon: HandCoins, perm: 'epr:regulate', orgs: ['regulator'] },
      { href: '/informal', label: 'Informal sector', icon: Users2, perm: 'informal:manage', orgs: ['ngo', 'cbo', 'recycler', 'regulator'] },
      { href: '/partners', label: 'Partnerships', icon: Handshake, perm: 'partners:manage', orgs: ['producer', 'pro', 'ngo', 'cbo', 'regulator'] },
      { href: '/impact', label: 'Impact', icon: Globe2, roles: ['funder', 'ngo_partner'] },
    ],
  },
  {
    label: 'Business',
    items: [
      { href: '/clients', label: 'Clients', icon: Users, perm: 'clients:read', orgs: ['operator'] },
      { href: '/finance', label: 'Finance', icon: Wallet, perm: 'finance:read', orgs: ['operator', 'recycler'] },
      { href: '/finance/invoices', label: 'Invoices', icon: Receipt, perm: 'finance:read', orgs: ['operator', 'recycler'] },
      { href: '/fees', label: 'Invoices to pay', icon: HandCoins, perm: 'fees:read', orgs: ['operator', 'recycler', 'producer', 'pro', 'ngo'] },
      { href: '/finance/ledger', label: 'Ledger', icon: BookOpen, perm: 'finance:read', orgs: ['operator', 'recycler'] },
      { href: '/hr', label: 'People', icon: UserCog, perm: 'hr:read', orgs: ['operator', 'recycler'] },
      { href: '/hr/payroll', label: 'Payroll', icon: Banknote, perm: 'hr:write', orgs: ['operator', 'recycler'] },
      { href: '/tasks', label: 'Tasks', icon: ListChecks, perm: 'tasks:manage', orgs: ['operator', 'recycler'] },
      { href: '/inventory', label: 'Inventory', icon: Boxes, perm: 'inventory:manage', orgs: ['operator', 'recycler'] },
      { href: '/support', label: 'Support', icon: LifeBuoy, perm: 'support:manage', orgs: ['operator'] },
      { href: '/marketing', label: 'Marketing', icon: Mail, perm: 'marketing:manage', orgs: ['operator'] },
      { href: '/marketplace', label: 'Marketplace', icon: Store, perm: 'marketplace:browse', roles: ['administrator', 'waste_recycler', 'producer', 'ngo_partner', 'platform_admin'] },
    ],
  },
  {
    label: 'Insight',
    items: [
      { href: '/analytics', label: 'Analytics', icon: LineChart, perm: 'analytics:read' },
      { href: '/rating', label: 'Eco rating and ESG', icon: Award, perm: 'ratings:read' },
      { href: '/carbon', label: 'Carbon estimate', icon: Leaf, perm: 'ai:use' },
      { href: '/reports', label: 'Reports', icon: FileBarChart, perm: 'reports:generate' },
    ],
  },
  {
    label: 'Administration',
    items: [
      { href: '/admin/requests', label: 'Access requests', icon: Inbox, perm: 'platform:manage' },
      { href: '/admin/users', label: 'Users', icon: UserCog, perm: 'users:manage' },
      { href: '/admin/integrations', label: 'Integrations', icon: Plug, perm: 'integrations:manage' },
      { href: '/admin/import', label: 'Import data', icon: Upload, perm: 'import:run' },
      { href: '/admin/audit', label: 'Audit trail', icon: ScrollText, perm: 'audit:read' },
      { href: '/admin/settings', label: 'Settings', icon: Settings, perm: 'settings:manage' },
    ],
  },
];

/** Client portal and resident app get their own short menus. */
export const CLIENT_NAV: NavGroup[] = [
  {
    label: 'Your service',
    items: [
      { href: '/portal', label: 'Overview', icon: Home },
      { href: '/portal/pickups', label: 'Pickups', icon: CalendarClock },
      { href: '/portal/invoices', label: 'Invoices', icon: Receipt },
      { href: '/portal/impact', label: 'Impact', icon: FileText },
      { href: '/portal/support', label: 'Support', icon: LifeBuoy },
    ],
  },
];
export const COMMUNITY_NAV: NavGroup[] = [
  {
    label: 'Your neighbourhood',
    items: [
      { href: '/community', label: 'Home', icon: Home },
      { href: '/community/report', label: 'Report a problem', icon: Camera },
      { href: '/community/rewards', label: 'Rewards', icon: Gift },
      { href: '/community/map', label: 'Drop-off points', icon: Landmark },
    ],
  },
];

/** Pages that are reached from inside other pages, with the permission each one needs on top of its list's rules. */
const PAGE_GUARDS: [string, Permission][] = [
  ['/licensing/apply', 'licensing:apply'], ['/manifests/new', 'manifests:write'], ['/processing/new', 'processing:write'],
  ['/epr/declare', 'epr:producer'], ['/collect', 'collections:write'],
];
/** Detail pages that decide for themselves who may see a record (a contractor opens a report assigned to them, for example). */
const SELF_SCOPED = ['/citizen-reports/'];
const SHARED = ['/account'];
const underPath = (path: string, base: string) => path === base || path.startsWith(base + '/');
const itemsOf = (menu: NavGroup[]) => menu.flatMap((g) => g.items);
const lookup = (menu: NavGroup[], path: string) => itemsOf(menu).filter((i) => underPath(path, i.href)).sort((a, b) => b.href.length - a.href.length)[0];

/**
 * Whether a person with this role (in this kind of organisation) can open `href`. It is the single rule behind the menu, the
 * page check in the app layout, and every link, button and alert that leads somewhere, so nobody is shown a way into a page
 * that will turn them away. Detail pages follow the list they belong to.
 */
export function canOpen(role: Role, orgType: OrgType | null, href: string): boolean {
  const path = (href.split(/[?#]/)[0].replace(/\/+$/, '')) || '/';
  if (SHARED.some((p) => underPath(path, p))) return true;
  if (SELF_SCOPED.some((p) => path.startsWith(p))) return role !== 'client_user' && role !== 'community_user';
  const guard = PAGE_GUARDS.filter(([p]) => underPath(path, p)).sort((a, b) => b[0].length - a[0].length)[0];
  if (guard && !can(role, guard[1])) return false;
  // Clients and residents see only their own menu.
  if (role === 'client_user' || role === 'community_user') return !!lookup(role === 'client_user' ? CLIENT_NAV : COMMUNITY_NAV, path);
  // Staff never open the client portal or the resident app.
  if (lookup(CLIENT_NAV, path) || lookup(COMMUNITY_NAV, path)) return false;
  const hit = lookup(NAV, path);
  if (!hit) return true;
  if (hit.roles && !hit.roles.includes(role)) return false;
  if (hit.perm && !can(role, hit.perm)) return false;
  if (hit.orgs && orgType && !hit.orgs.includes(orgType)) return false;
  return true;
}

export function navFor(role: Role, orgType: OrgType | null = null): NavGroup[] {
  if (role === 'client_user') return CLIENT_NAV;
  if (role === 'community_user') return COMMUNITY_NAV;
  return NAV.map((g) => ({
    ...g,
    items: g.items.filter((i) => (i.roles ? i.roles.includes(role) : true) && (i.perm ? can(role, i.perm) : true) && (!orgType || !i.orgs || i.orgs.includes(orgType))),
  })).filter((g) => g.items.length);
}

export const homeFor = (role: Role) => (role === 'client_user' ? '/portal' : role === 'community_user' ? '/community' : role === 'consultant' ? '/consultancy' : role === 'verifier' ? '/verification' : role === 'env_manager' ? '/environment' : '/overview');
