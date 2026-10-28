import Link from 'next/link';
import { AlertTriangle, ArrowRight, CircleCheck } from 'lucide-react';
import { cn } from '@/lib/utils';
import { getUser } from '@/server/auth/session';
import { canOpen } from '@/lib/nav';

export type Attention = { title: string; detail?: string; href: string; tone?: 'warn' | 'danger' | 'info' };

/** What needs doing next, most urgent first. An empty list says so plainly. */
export async function AttentionList({ items, empty = 'Nothing needs your attention.' }: { items: Attention[]; empty?: string }) {
  const u = await getUser();
  if (!items.length) return <div className="flex items-center gap-2 rounded-md border border-line bg-surface px-4 py-4 text-sm text-muted"><CircleCheck className="size-4 text-ok" /> {empty}</div>;
  return (
    <ul className="divide-y divide-line rounded-md border border-line bg-surface">
      {items.map((a) => {
        const open = !u || canOpen(u.role, u.orgType, a.href);
        const body = (<>
          <AlertTriangle className={cn('size-4 shrink-0', a.tone === 'danger' ? 'text-danger' : a.tone === 'info' ? 'text-info' : 'text-warn')} />
          <span className="min-w-0 flex-1"><span className="block font-medium">{a.title}</span>{a.detail && <span className="block text-sm text-muted">{a.detail}</span>}</span>
          {open && <ArrowRight className="size-4 text-faint transition-transform group-hover:translate-x-0.5" />}
        </>);
        return (
          <li key={a.href + a.title}>
            {open ? <Link href={a.href} className="group flex items-center gap-3 px-4 py-3 hover:bg-sunken/60">{body}</Link> : <div className="flex items-center gap-3 px-4 py-3">{body}</div>}
          </li>
        );
      })}
    </ul>
  );
}
