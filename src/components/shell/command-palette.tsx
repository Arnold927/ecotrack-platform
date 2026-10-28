'use client';
import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Command } from 'cmdk';
import { Search, CornerDownLeft } from 'lucide-react';
import { navFor } from '@/lib/nav';
import type { OrgType, Role } from '@/server/rbac';
import { Button } from '@/components/ui/button';

type Hit = { kind: string; label: string; sub?: string; href: string };

export function CommandPalette({ role, orgType }: { role: Role; orgType?: OrgType | null }) {
  const [open, setOpen] = React.useState(false);
  const [q, setQ] = React.useState('');
  const [hits, setHits] = React.useState<Hit[]>([]);
  const router = useRouter();
  const items = React.useMemo(() => navFor(role, orgType ?? null).flatMap((g) => g.items.map((i) => ({ ...i, group: g.label }))), [role, orgType]);

  React.useEffect(() => {
    const h = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen((o) => !o); } };
    window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h);
  }, []);

  React.useEffect(() => {
    if (q.trim().length < 2) { setHits([]); return; }
    const ctl = new AbortController();
    const id = setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(q.trim())}`, { signal: ctl.signal }).then((r) => (r.ok ? r.json() : { hits: [] })).then((d) => setHits(d.hits ?? [])).catch(() => {});
    }, 180);
    return () => { clearTimeout(id); ctl.abort(); };
  }, [q]);

  const go = (href: string) => { setOpen(false); setQ(''); router.push(href); };

  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setOpen(true)} className="w-9 justify-center px-0 text-muted sm:w-64 sm:justify-start sm:px-3" aria-label="Search and jump to">
        <Search /> <span className="hidden sm:inline">Search or jump to</span>
        <kbd className="ml-auto hidden rounded border border-line px-1.5 text-xs text-faint sm:inline">Ctrl K</kbd>
      </Button>
      <Command.Dialog open={open} onOpenChange={setOpen} label="Search" shouldFilter={false}
        overlayClassName="fixed inset-0 z-50 bg-ink/40" contentClassName="fixed left-1/2 top-[14vh] z-50 w-[calc(100vw-2rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-lg border border-line bg-surface shadow-pop">
        <div className="flex items-center gap-2 border-b border-line px-4">
          <Search className="size-4 text-faint" />
          <Command.Input value={q} onValueChange={setQ} placeholder="Find a page, manifest, collection or client" className="h-12 flex-1 bg-transparent text-base outline-none placeholder:text-faint" />
        </div>
        <Command.List className="max-h-[50vh] overflow-y-auto p-2 scroll-thin">
          <Command.Empty className="px-3 py-8 text-center text-sm text-muted">Nothing found.</Command.Empty>
          {hits.length > 0 && (
            <Command.Group heading="Records" className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:text-faint">
              {hits.map((h) => (
                <Command.Item key={h.href} value={h.href} onSelect={() => go(h.href)} className="flex cursor-pointer items-center justify-between gap-3 rounded px-2.5 py-2 text-sm data-[selected=true]:bg-sunken">
                  <span><span className="font-medium">{h.label}</span>{h.sub && <span className="ml-2 text-muted">{h.sub}</span>}</span>
                  <span className="text-xs text-faint">{h.kind}</span>
                </Command.Item>
              ))}
            </Command.Group>
          )}
          <Command.Group heading="Pages" className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:text-faint">
            {items.filter((i) => !q.trim() || i.label.toLowerCase().includes(q.trim().toLowerCase()) || i.group.toLowerCase().includes(q.trim().toLowerCase())).map((i) => (
              <Command.Item key={i.href} value={i.href} onSelect={() => go(i.href)} className="flex cursor-pointer items-center gap-3 rounded px-2.5 py-2 text-sm data-[selected=true]:bg-sunken">
                <i.icon className="size-4 text-muted" /> {i.label}
                <CornerDownLeft className="ml-auto size-3.5 text-faint" />
              </Command.Item>
            ))}
          </Command.Group>
        </Command.List>
      </Command.Dialog>
    </>
  );
}
