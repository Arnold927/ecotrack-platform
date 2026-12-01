import { describe, it, expect } from 'vitest';
import { existsSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { NAV, CLIENT_NAV, COMMUNITY_NAV, navFor, homeFor, canOpen } from '@/lib/nav';
import { ROLES } from '@/server/rbac';

/** Every URL the app can serve, derived from the folders under src/app (route groups removed). */
function routes(dir = path.resolve('src/app'), prefix = ''): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (!statSync(full).isDirectory()) { if (name === 'page.tsx') out.push(prefix || '/'); continue; }
    const seg = name.startsWith('(') ? '' : '/' + name;
    out.push(...routes(full, prefix + seg));
  }
  return out;
}
const known = new Set(routes());
const matches = (href: string) => known.has(href) || [...known].some((r) => new RegExp('^' + r.replace(/\[[^\]]+\]/g, '[^/]+') + '$').test(href));

describe('navigation', () => {
  it('points every menu entry at a page that exists', () => {
    const hrefs = [...NAV, ...CLIENT_NAV, ...COMMUNITY_NAV].flatMap((g) => g.items.map((i) => i.href));
    expect(hrefs.length).toBeGreaterThan(40);
    expect(hrefs.filter((h) => !matches(h))).toEqual([]);
  });
  it('has no duplicate hrefs inside one group and gives every role a home that exists', () => {
    for (const g of [...NAV, ...CLIENT_NAV, ...COMMUNITY_NAV]) expect(new Set(g.items.map((i) => i.href)).size).toBe(g.items.length);
    for (const r of ROLES) expect(matches(homeFor(r))).toBe(true);
  });
  it('shows each role something, and only the portal menu to portal roles', () => {
    for (const r of ROLES) expect(navFor(r).flatMap((g) => g.items).length).toBeGreaterThan(0);
    expect(navFor('client_user')).toBe(CLIENT_NAV);
    expect(navFor('community_user')).toBe(COMMUNITY_NAV);
  });
  it('keeps staff-only areas out of the field and producer menus', () => {
    const flat = (r: (typeof ROLES)[number]) => navFor(r).flatMap((g) => g.items.map((i) => i.href));
    expect(flat('waste_collector')).not.toContain('/finance');
    expect(flat('producer')).not.toContain('/hr');
    expect(flat('platform_admin')).toContain('/admin/requests');
    expect(flat('administrator')).not.toContain('/admin/requests');
  });
});

describe('who can open what', () => {
  it('lets a role open everything its own menu shows', () => {
    for (const r of ROLES) for (const g of navFor(r, r === 'administrator' ? 'operator' : null)) for (const i of g.items) expect(canOpen(r, r === 'administrator' ? 'operator' : null, i.href), `${r} ${i.href}`).toBe(true);
  });
  it('closes the doors the menu hides', () => {
    expect(canOpen('community_user', null, '/finance')).toBe(false);
    expect(canOpen('client_user', null, '/collections')).toBe(false);
    expect(canOpen('waste_collector', 'operator', '/finance/invoices')).toBe(false);
    expect(canOpen('fleet_manager', 'operator', '/licensing/apply')).toBe(false);
    expect(canOpen('administrator', 'operator', '/receiving')).toBe(false);
    expect(canOpen('producer', 'producer', '/hr')).toBe(false);
    expect(canOpen('administrator', 'operator', '/admin/requests')).toBe(false);
  });
  it('treats an id, a query string or a trailing slash like the page it belongs to', () => {
    expect(canOpen('accountant', 'operator', '/finance/invoices/abc?x=1')).toBe(true);
    expect(canOpen('waste_collector', 'operator', '/finance/invoices/abc/')).toBe(false);
    expect(canOpen('community_user', null, '/account')).toBe(true);
    expect(canOpen('platform_admin', null, '/admin/requests')).toBe(true);
  });
  it('keeps a verifier read-only, a consultancy out of the verifier queue, and the register pages with the organisation', () => {
    expect(canOpen('verifier', 'verifier', '/verification')).toBe(true);
    expect(canOpen('verifier', 'verifier', '/verification/abc')).toBe(true);
    expect(canOpen('verifier', 'verifier', '/environment/access')).toBe(false);
    expect(canOpen('verifier', 'verifier', '/consultancy/branding')).toBe(false);
    expect(canOpen('consultant', 'consultant', '/verification')).toBe(false);
    expect(canOpen('consultant', 'consultant', '/consultancy/branding')).toBe(true);
    expect(canOpen('env_manager', 'business', '/consultancy/branding')).toBe(false);
    expect(canOpen('env_manager', 'business', '/ems/legal')).toBe(true);
    expect(canOpen('env_manager', 'business', '/environment/access')).toBe(true);
    expect(canOpen('collector' as never, 'operator', '/ems/legal')).toBe(false);
  });
});
