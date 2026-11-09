'use client';
import * as React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { PanelLeftClose, PanelLeftOpen, ChevronDown, ChevronsUpDown, Link2, Car, Landmark, Recycle, Briefcase, LineChart, Settings, Home, Leaf, Folder } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { navFor, homeFor, type NavGroup, type NavItem } from '@/lib/nav';
import type { OrgType, Role } from '@/server/rbac';
import { Tip } from '@/components/ui/menu';
import { LogoMark, Wordmark } from '@/components/logo';

function active(path: string, href: string, all: NavItem[]) {
  if (path === href) return true;
  // the longest matching href wins so /finance/invoices does not also light up /finance
  const better = all.some((o) => o.href !== href && o.href.length > href.length && (path === o.href || path.startsWith(o.href + '/')));
  return path.startsWith(href + '/') && !better;
}

/** One icon per group, used when the sidebar is icon-only and the group's name has no room. */
const GROUP_ICON: Record<string, LucideIcon> = {
  'Chain of custody': Link2, Fleet: Car, Regulation: Landmark, 'EPR and impact': Recycle, Business: Briefcase,
  Insight: LineChart, Administration: Settings, 'Your service': Home, 'Your neighbourhood': Leaf,
};
/** A menu with more entries than this starts with the groups you are not using folded away. */
const LONG_MENU = 14;
const STORE = 'et_nav_groups';

export function NavList({ role, orgType, collapsed, onNavigate, idPrefix = 'nav' }: { role: Role; orgType?: OrgType | null; collapsed?: boolean; onNavigate?: () => void; idPrefix?: string }) {
  const path = usePathname();
  const groups = React.useMemo(() => navFor(role, orgType ?? null), [role, orgType]);
  const all = groups.flatMap((g) => g.items);
  const long = all.length > LONG_MENU;
  // What the person chose by hand, remembered between visits. Nothing chosen means the default for this menu.
  const [chosen, setChosen] = React.useState<Record<string, boolean>>({});
  React.useEffect(() => { try { setChosen(JSON.parse(localStorage.getItem(STORE) || '{}')); } catch { /* private mode */ } }, []);
  const activeGroup = groups.find((g) => g.items.some((it) => active(path, it.href, all)))?.label;
  // Going to a page opens the group it lives in, so the current page is never hidden.
  React.useEffect(() => {
    if (!activeGroup) return;
    setChosen((c) => { if (c[activeGroup] !== false) return c; const n = { ...c }; delete n[activeGroup]; try { localStorage.setItem(STORE, JSON.stringify(n)); } catch { /* ignore */ } return n; });
  }, [path, activeGroup]);
  const isOpen = (g: NavGroup, gi: number) => gi === 0 || (chosen[g.label] ?? (!long || g.label === activeGroup));
  const toggle = (g: NavGroup, gi: number) => setChosen((c) => { const n = { ...c, [g.label]: !isOpen(g, gi) }; try { localStorage.setItem(STORE, JSON.stringify(n)); } catch { /* ignore */ } return n; });
  const setAll = (open: boolean) => setChosen(() => { const n = Object.fromEntries(groups.slice(1).map((g) => [g.label, open || g.label === activeGroup])); try { localStorage.setItem(STORE, JSON.stringify(n)); } catch { /* ignore */ } return n; });
  const allOpen = groups.every((g, gi) => isOpen(g, gi));
  return (
    <nav aria-label="Main" className="flex-1 overflow-y-auto overflow-x-hidden px-2 pb-4 scroll-thin">
      {groups.map((g, gi) => {
        const open = isOpen(g, gi);
        const GIcon = GROUP_ICON[g.label] ?? Folder;
        const listId = `${idPrefix}-group-${gi}`;
        const header = gi === 0 ? null : collapsed ? (
          <Tip label={`${g.label}${open ? '' : ` (${g.items.length})`}`}>
            <button type="button" onClick={() => toggle(g, gi)} aria-expanded={open} aria-controls={listId}
              className={cn('relative flex h-9 w-full items-center justify-center rounded text-faint transition-colors hover:bg-sunken hover:text-ink', open && 'text-ink')}>
              <GIcon className="size-[18px]" aria-hidden />
              <span className="sr-only">{g.label}</span>
              <ChevronDown aria-hidden className={cn('absolute bottom-0.5 right-1 size-2.5 transition-transform', !open && '-rotate-90')} />
            </button>
          </Tip>
        ) : (
          <button type="button" onClick={() => toggle(g, gi)} aria-expanded={open} aria-controls={listId}
            className="group flex h-8 w-full items-center gap-1.5 rounded px-2.5 text-left text-xs font-medium text-faint transition-colors hover:bg-sunken hover:text-ink">
            <span className="flex-1 truncate">{g.label}</span>
            {!open && <span className="num rounded-sm bg-sunken px-1.5 text-[11px] leading-5 text-muted group-hover:bg-surface">{g.items.length}</span>}
            <ChevronDown aria-hidden className={cn('size-3.5 shrink-0 transition-transform', !open && '-rotate-90')} />
          </button>
        );
        return (
          <div key={g.label} className={cn(gi > 0 && (collapsed ? 'mt-2 border-t border-line pt-2' : 'mt-3'))}>
            {header}
            <ul id={listId} className={open ? 'grid gap-0.5' : 'hidden'}>
              {g.items.map((it) => {
                const on = active(path, it.href, all);
                const link = (
                  <Link href={it.href} onClick={onNavigate} aria-current={on ? 'page' : undefined}
                    className={cn('group relative flex h-9 items-center gap-3 rounded px-2.5 text-sm font-medium transition-colors',
                      on ? 'bg-primary text-primary-fg' : 'text-muted hover:bg-sunken hover:text-ink', collapsed && 'justify-center px-0')}>
                    <it.icon className="size-[18px] shrink-0" aria-hidden />
                    {!collapsed && <span className="truncate">{it.label}</span>}
                    {collapsed && <span className="sr-only">{it.label}</span>}
                  </Link>
                );
                return <li key={it.href}>{collapsed ? <Tip label={it.label}>{link}</Tip> : link}</li>;
              })}
            </ul>
          </div>
        );
      })}
      {groups.length > 2 && !collapsed && (
        <button type="button" onClick={() => setAll(!allOpen)} className="mt-3 flex h-8 w-full items-center gap-2 rounded px-2.5 text-xs text-faint hover:bg-sunken hover:text-ink">
          <ChevronsUpDown className="size-3.5" aria-hidden />{allOpen ? 'Fold all groups' : 'Show all groups'}
        </button>
      )}
    </nav>
  );
}

export function Sidebar({ role, orgType }: { role: Role; orgType?: OrgType | null }) {
  const [collapsed, setCollapsed] = React.useState(false);
  // Nobody has chosen yet: give the page the room on tablets and small laptops, and the labels on wide screens.
  React.useEffect(() => { try { const v = localStorage.getItem('et_nav'); setCollapsed(v === null ? window.matchMedia('(max-width: 1279px)').matches : v === '1'); } catch {} }, []);
  const toggle = () => setCollapsed((c) => { const n = !c; try { localStorage.setItem('et_nav', n ? '1' : '0'); } catch {} return n; });
  return (
    <aside className={cn('no-print sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-line bg-surface transition-[width] md:flex', collapsed ? 'w-16' : 'w-60')}>
      <div className={cn('flex h-14 items-center', collapsed ? 'justify-center' : 'px-4')}>
        <Link href={homeFor(role)} aria-label="EcoImpact home">{collapsed ? <LogoMark className="h-8" /> : <Wordmark className="h-9" />}</Link>
      </div>
      <NavList role={role} orgType={orgType} collapsed={collapsed} />
      <button onClick={toggle} className="flex h-11 items-center gap-2 border-t border-line px-4 text-sm text-muted hover:text-ink" aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
        {collapsed ? <PanelLeftOpen className="size-4" /> : <><PanelLeftClose className="size-4" /> Collapse</>}
      </button>
    </aside>
  );
}
