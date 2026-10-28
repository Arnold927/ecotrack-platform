import { db, t } from '../../src/db';
import { hashPassword } from '../../src/server/crypto';
import type { Role } from '../../src/server/rbac';
import { DEMO_PASSWORD, slugify } from './util';

type OrgSeed = { key: string; type: typeof t.organizations.$inferInsert['type']; name: string; county?: string; address?: string; lat?: number; lon?: number; licenseNo?: string; kraPin?: string };

const ORGS: OrgSeed[] = [
  { key: 'vwm', type: 'operator', name: 'Virgin Waste Man Ltd', county: 'Nairobi', address: 'Kasarani, Nairobi', lat: -1.2196, lon: 36.8987, licenseNo: 'NEMA/TL/2024/0418', kraPin: 'P051234567X' },
  { key: 'mtaani', type: 'operator', name: 'Mtaani Haulers Ltd', county: 'Nairobi', address: 'Embakasi, Nairobi', lat: -1.3195, lon: 36.9009, licenseNo: 'NEMA/TL/2023/0231', kraPin: 'P051987654Z' },
  { key: 'krw', type: 'recycler', name: 'Kasarani Recovery Works', county: 'Nairobi', address: 'Kasarani, Nairobi', lat: -1.2210, lon: 36.8990, licenseNo: 'NEMA/RF/2024/0102' },
  { key: 'mpr', type: 'recycler', name: 'Mukuru Plastics Recyclers', county: 'Nairobi', address: 'Mukuru kwa Njenga, Nairobi', lat: -1.3070, lon: 36.8680, licenseNo: 'NEMA/RF/2023/0077' },
  { key: 'ncc', type: 'municipality', name: 'Nairobi City County, Environment and Solid Waste Management', county: 'Nairobi', address: 'City Hall, Nairobi', lat: -1.2864, lon: 36.8219 },
  { key: 'nema', type: 'regulator', name: 'NEMA Kenya', county: 'Nairobi', address: 'South C, Nairobi', lat: -1.3190, lon: 36.8280 },
  { key: 'savanna', type: 'producer', name: 'Savanna Drinks Ltd', county: 'Nairobi', address: 'Industrial Area, Nairobi', kraPin: 'P051555111A' },
  { key: 'nuru', type: 'producer', name: 'Nuru Consumer Goods', county: 'Nairobi', address: 'Ruaraka, Nairobi', kraPin: 'P051555222B' },
  { key: 'pro', type: 'pro', name: 'Kenya Packaging Recovery Organisation', county: 'Nairobi', address: 'Westlands, Nairobi' },
  { key: 'mukuru', type: 'cbo', name: 'Mukuru Youth Waste Collective', county: 'Nairobi', address: 'Mukuru, Nairobi', lat: -1.3100, lon: 36.8600 },
  { key: 'greenbelt', type: 'ngo', name: 'Green Belt Foundation', county: 'Nairobi', address: 'Lavington, Nairobi' },
  { key: 'impact', type: 'funder', name: 'Lake and Ocean Impact Fund', address: 'Nairobi' },
];

type UserSeed = { email: string; name: string; role: Role; org: string | null; phone?: string };
const USERS: UserSeed[] = [
  { email: 'admin@ecotrack.test', name: 'Platform Admin', role: 'platform_admin', org: null },
  // Virgin Waste Man: the operator the pilot sheets came from
  { email: 'administrator@ecotrack.test', name: 'Amina Wekesa', role: 'administrator', org: 'vwm', phone: '+254711000001' },
  { email: 'fleet@ecotrack.test', name: 'Brian Kiptoo', role: 'fleet_manager', org: 'vwm', phone: '+254711000002' },
  { email: 'accountant@ecotrack.test', name: 'Grace Njeri', role: 'accountant', org: 'vwm', phone: '+254711000003' },
  { email: 'clients@ecotrack.test', name: 'Samuel Mutua', role: 'client_manager', org: 'vwm', phone: '+254711000004' },
  { email: 'collector@ecotrack.test', name: 'Peter Otieno', role: 'waste_collector', org: 'vwm', phone: '+254711000005' },
  { email: 'collector2@ecotrack.test', name: 'Mary Wanjiku', role: 'waste_collector', org: 'vwm', phone: '+254711000006' },
  { email: 'collector3@ecotrack.test', name: 'Hassan Abdi', role: 'waste_collector', org: 'vwm', phone: '+254711000007' },
  { email: 'client@ecotrack.test', name: 'Zimmerman Estate Residents', role: 'client_user', org: 'vwm' },
  // other organisations
  { email: 'recycler@ecotrack.test', name: 'Janet Achieng', role: 'waste_recycler', org: 'krw', phone: '+254722000001' },
  { email: 'recycler2@ecotrack.test', name: 'Moses Karanja', role: 'waste_recycler', org: 'mpr', phone: '+254722000002' },
  { email: 'municipality@ecotrack.test', name: 'Dr. Faith Chebet', role: 'municipality', org: 'ncc', phone: '+254733000001' },
  { email: 'nema@ecotrack.test', name: 'Daniel Mwangi', role: 'nema_officer', org: 'nema', phone: '+254733000002' },
  { email: 'producer@ecotrack.test', name: 'Lucy Wairimu', role: 'producer', org: 'savanna', phone: '+254744000001' },
  { email: 'producer2@ecotrack.test', name: 'Kevin Omondi', role: 'producer', org: 'nuru', phone: '+254744000002' },
  { email: 'pro@ecotrack.test', name: 'Naomi Cheruiyot', role: 'producer', org: 'pro', phone: '+254744000003' },
  { email: 'ngo@ecotrack.test', name: 'Esther Mumbi', role: 'ngo_partner', org: 'mukuru', phone: '+254755000001' },
  { email: 'greenbelt@ecotrack.test', name: 'Paul Ndung’u', role: 'ngo_partner', org: 'greenbelt', phone: '+254755000002' },
  { email: 'funder@ecotrack.test', name: 'Robert Kimani', role: 'funder', org: 'impact' },
  { email: 'resident@ecotrack.test', name: 'Wanjiru Kamau', role: 'community_user', org: null, phone: '+254766000001' },
];

export type Seeded = { orgs: Record<string, string>; users: Record<string, string>; byEmail: Record<string, string> };

export async function seedOrgsAndUsers(): Promise<Seeded> {
  const orgs: Record<string, string> = {};
  for (const o of ORGS) {
    const [row] = await db.insert(t.organizations).values({
      type: o.type, name: o.name, slug: slugify(o.name).slice(0, 60), county: o.county, address: o.address,
      lat: o.lat, lon: o.lon, licenseNo: o.licenseNo, kraPin: o.kraPin,
    }).returning({ id: t.organizations.id });
    orgs[o.key] = row.id;
  }
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const users: Record<string, string> = {};
  const byEmail: Record<string, string> = {};
  for (const u of USERS) {
    const [row] = await db.insert(t.users).values({
      email: u.email, name: u.name, role: u.role, phone: u.phone, passwordHash, orgId: u.org ? orgs[u.org] : null,
    }).returning({ id: t.users.id });
    users[`${u.role}:${u.org ?? 'none'}:${u.name}`] = row.id;
    byEmail[u.email] = row.id;
  }
  return { orgs, users, byEmail };
}
