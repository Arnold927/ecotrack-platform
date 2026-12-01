import { desc, eq, or, isNull, and } from 'drizzle-orm';
import { db, t } from '@/db';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { requireUser } from '@/server/auth/session';
import { canOpen } from '@/lib/nav';
import { Sidebar } from '@/components/shell/sidebar';
import { Topbar } from '@/components/shell/topbar';
import { actingOrg } from '@/server/env/acting';
import { ActionButton } from '@/components/quick-form';
import { closeClientAction } from '@/app/actions/environment';
import { supportEmail, supportPhone, supportPhone2 } from '@/lib/support';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  // One rule for the menu and for the page itself: if a role has no menu entry for a page, the page is not theirs to open.
  const path = (await headers()).get('x-pathname');
  if (path && !canOpen(user.role, user.orgType, path)) redirect('/forbidden');
  const rows = await db.select().from(t.notifications)
    .where(or(eq(t.notifications.userId, user.id), user.orgId ? and(isNull(t.notifications.userId), eq(t.notifications.orgId, user.orgId)) : undefined))
    .orderBy(desc(t.notifications.createdAt)).limit(15);
  const acting = user.role === 'consultant' || user.role === 'verifier' || user.role === 'platform_admin' ? await actingOrg(user) : null;
  return (
    <div className="flex min-h-dvh">
      <Sidebar role={user.role} orgType={user.orgType} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar
          user={{ name: user.name, email: user.email, role: user.role, orgName: user.orgName, orgType: user.orgType }}
          supportPhone={supportPhone()}
          supportPhone2={supportPhone2()}
          supportEmail={supportEmail()}
          notifications={rows.map((n) => ({ id: n.id, title: n.title, body: n.body, href: n.href, kind: n.kind, createdAt: n.createdAt.toISOString(), read: !!n.readAt }))}
        />
        {acting?.forOther && (
          <div role="status" className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-primary-soft px-4 py-2 text-sm sm:px-6 lg:px-8">
            <span>You are working in the records of <strong>{acting.name}</strong>. {user.role === 'verifier' ? 'You can read these records and sign off reports, not change them.' : 'What you enter is saved under your name.'}</span>
            <ActionButton action={closeClientAction} values={{ _: '1' }} variant="secondary" pending="Switching">Switch client</ActionButton>
          </div>
        )}
        <main id="main" tabIndex={-1} className="focus:outline-none mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 sm:px-6 lg:px-8">{children}</main>
      </div>
    </div>
  );
}
