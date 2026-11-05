'use client';
import * as React from 'react';
import Link from 'next/link';
import { Bell, LogOut, Menu, User } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { DropdownContent, DropdownItem, DropdownLabel, DropdownMenu, DropdownSeparator, DropdownTrigger, Popover, PopoverContent, PopoverTrigger } from '@/components/ui/menu';
import { Avatar } from '@/components/shell/avatar';
import { NavList } from './sidebar';
import { CommandPalette } from './command-palette';
import { ThemeToggle } from './theme';
import { SyncStatus } from './sync-status';
import { HelpMenu } from './help-menu';
import { Wordmark } from '@/components/logo';
import { ROLE_LABEL, type OrgType, type Role } from '@/server/rbac';
import { timeAgo } from '@/lib/utils';
import { logoutAction } from '@/app/actions/auth';
import { forgetCachedPages } from '@/components/pwa-register';
import { markAllReadAction } from '@/app/actions/shell';
import { SafeForm } from '@/components/action-form';

export type NotificationRow = { id: string; title: string; body: string | null; href: string | null; kind: string; createdAt: string; read: boolean };

export function Topbar({ user, notifications, supportPhone, supportPhone2, supportEmail }: { user: { name: string; email: string; role: Role; orgName: string | null; orgType: OrgType | null }; notifications: NotificationRow[]; supportPhone: string; supportPhone2?: string; supportEmail?: string }) {
  const [menu, setMenu] = React.useState(false);
  const unread = notifications.filter((n) => !n.read).length;
  return (
    <header className="no-print sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-line bg-bg/90 px-3 backdrop-blur sm:px-6">
      <Dialog open={menu} onOpenChange={setMenu}>
        <DialogTrigger asChild><Button variant="ghost" size="icon" className="md:hidden" aria-label="Open menu"><Menu /></Button></DialogTrigger>
        <DialogContent title="Menu" hideTitle className="left-0 top-0 flex h-dvh max-h-dvh max-w-72 translate-x-0 translate-y-0 flex-col rounded-none p-0 [&>div]:mt-0 [&>div]:flex [&>div]:min-h-0 [&>div]:flex-1 [&>div]:flex-col">
          <div className="flex h-14 items-center px-4"><Wordmark /></div>
          <NavList role={user.role} orgType={user.orgType} idPrefix="nav-drawer" onNavigate={() => setMenu(false)} />
        </DialogContent>
      </Dialog>

      <div className="hidden min-w-0 md:block">
        <p className="truncate text-sm font-medium">{user.orgName ?? 'EcoImpact'}</p>
        <p className="truncate text-xs text-muted">{ROLE_LABEL[user.role]}</p>
      </div>

      <div className="ml-auto flex items-center gap-1.5">
        <CommandPalette role={user.role} orgType={user.orgType} />
        <SyncStatus />
        <ThemeToggle />
        <HelpMenu phone={supportPhone} phone2={supportPhone2} email={supportEmail} who={{ name: user.name, role: ROLE_LABEL[user.role], org: user.orgName }} />
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="ghost" size="icon" className="relative" aria-label={unread ? `${unread} unread notifications` : 'Notifications'}>
              <Bell />{unread > 0 && <span className="absolute right-1.5 top-1.5 size-2 rounded-full bg-action ring-2 ring-bg" />}
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-96 p-0">
            <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
              <p className="font-semibold">Notifications</p>
              {unread > 0 && <SafeForm action={markAllReadAction}><Button variant="link" size="sm" type="submit">Mark all read</Button></SafeForm>}
            </div>
            <ul className="max-h-96 overflow-y-auto scroll-thin">
              {notifications.length === 0 && <li className="px-4 py-8 text-center text-sm text-muted">You are all caught up.</li>}
              {notifications.map((n) => (
                <li key={n.id} className="border-b border-line last:border-0">
                  <Link href={n.href ?? '#'} className="block px-4 py-3 hover:bg-sunken">
                    <div className="flex items-start gap-2">
                      {!n.read && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-action" aria-label="Unread" />}
                      <div className="min-w-0"><p className="text-sm font-medium">{n.title}</p>{n.body && <p className="text-sm text-muted">{n.body}</p>}<p className="mt-0.5 text-xs text-faint">{timeAgo(n.createdAt)}</p></div>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          </PopoverContent>
        </Popover>
        <DropdownMenu modal={false}>
          <DropdownTrigger asChild><button className="rounded-full" aria-label="Account menu"><Avatar name={user.name} /></button></DropdownTrigger>
          <DropdownContent align="end">
            <DropdownLabel><span className="block text-sm font-medium text-ink">{user.name}</span>{user.email}</DropdownLabel>
            <DropdownSeparator />
            <DropdownItem asChild><Link href="/account"><User /> Your account</Link></DropdownItem>
            {/* The menu must stay open while the form submits: closing it first removes the form, and the browser cancels the sign-out. */}
            <SafeForm action={logoutAction} onSubmit={forgetCachedPages}><DropdownItem asChild onSelect={(e) => e.preventDefault()}><button type="submit" className="w-full"><LogOut /> Sign out</button></DropdownItem></SafeForm>
          </DropdownContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
