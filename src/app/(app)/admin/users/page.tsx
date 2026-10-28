import { requireCan } from '@/server/auth/session';
import { usersOverview } from '@/server/admin/users';
import { ROLE_LABEL } from '@/server/rbac';
import { PageHeader, Ledger, Section, Panel } from '@/components/page';
import { FilteredList } from '@/components/filtered-list';
import { StatusBadge } from '@/components/ui/badge';
import { ActionButton, FormDialog } from '@/components/quick-form';
import { LinkButton, LinkFormDialog } from '@/components/link-reveal';
import { changeRoleAction, inviteUserAction, resetLinkAction, revokeInviteAction, setUserStatusAction } from '@/app/actions/admin';
import { resetTwoFactorAction } from '@/app/actions/auth';
import { fmtDate, fmtDateTime } from '@/lib/utils';

export const metadata = { title: 'Users' };

export default async function UsersPage() {
  const u = await requireCan('users:manage');
  const d = await usersOverview(u);
  const roleOpts = d.assignable.map((r) => ({ value: r, label: ROLE_LABEL[r] }));
  return (
    <>
      <PageHeader title="Users" description="Who can sign in to your organisation and what they can do. Changes take effect the next time they load a page."
        actions={roleOpts.length > 0 && <LinkFormDialog trigger="Invite someone" title="Invite someone" description="They get an email with a link to choose their own password. You also get the link, in case the email does not arrive." submit="Create invitation" path="/invite/" linkTitle="Invitation link" action={inviteUserAction} fields={[{ name: 'email', label: 'Email address', type: 'email', span: 2 }, { name: 'role', label: 'Role', type: 'select', required: true, value: roleOpts[0].value, options: roleOpts }]} />} />
      <Ledger items={[{ label: 'People', value: String(d.users.length) }, { label: 'Active', value: String(d.users.filter((x) => x.status === 'active').length), tone: 'ok' }, { label: 'Suspended', value: String(d.users.filter((x) => x.status !== 'active').length), tone: d.users.some((x) => x.status !== 'active') ? 'warn' : undefined }, { label: 'Invitations waiting', value: String(d.invites.length) }]} />
      <Section title="People">
        <FilteredList list noun="person" className="divide-y divide-line overflow-hidden rounded-md border border-line bg-surface" placeholder="Search name, email or role"
          facets={[{ key: 'role', label: 'Role' }, { key: 'state', label: 'Status', labels: { active: 'Active', suspended: 'Suspended' } }, ...(u.role === 'platform_admin' ? [{ key: 'org', label: 'Organisation' }] : [])]}
          sorts={[{ key: 'name', label: 'Name', dir: 'asc' }, { key: 'recent', label: 'Signed in most recently', dir: 'desc' }, { key: 'role', label: 'Role', dir: 'asc' }]}
          items={d.users.map((x) => ({ key: x.id, text: `${x.name} ${x.email} ${x.roleLabel} ${u.role === 'platform_admin' ? x.org : ''}`,
            facets: { role: x.roleLabel, state: x.status === 'active' && !x.locked ? 'active' : 'suspended', org: x.org }, sort: { name: x.name, recent: x.lastLoginAt ? new Date(x.lastLoginAt).toISOString() : '', role: x.roleLabel }, node: (
            <li key={x.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0"><p className="font-medium">{x.name}{x.self ? <span className="text-muted"> (you)</span> : null}</p><p className="text-sm text-muted">{x.email} · {x.roleLabel}{u.role === 'platform_admin' ? ` · ${x.org}` : ''} · {x.twoStep ? 'two-step on' : 'two-step off'} · {x.lastLoginAt ? `last in ${fmtDateTime(x.lastLoginAt)}` : 'never signed in'}</p></div>
              <div className="flex flex-wrap items-center gap-2"><StatusBadge status={x.status === 'active' ? (x.locked ? 'suspended' : 'active') : 'suspended'} />
                {!x.self && x.role !== 'client_user' && roleOpts.length > 0 && <FormDialog trigger="Change role" icon={false} size="sm" title={`Role for ${x.name}`} action={changeRoleAction} hidden={{ id: x.id }} resetOnSuccess={false} submit="Save role" fields={[{ name: 'role', label: 'Role', type: 'select', required: true, value: x.role, options: roleOpts }]} />}
                {!x.self && <LinkButton action={resetLinkAction} id={x.id} path="/reset/" linkTitle={`Password reset for ${x.name}`}>Reset link</LinkButton>}
                {!x.self && x.twoStep && <FormDialog trigger="Reset two-step" icon={false} size="sm" title={`Reset two-step sign-in for ${x.name}`} description="Use this when they have lost their phone and their recovery codes. They sign in with their password and set it up again. Check it is really them first." action={resetTwoFactorAction} hidden={{ id: x.id }} submit="Reset two-step sign-in" pending="Resetting" fields={[]} />}
                {!x.self && (x.status === 'active' ? <ActionButton action={setUserStatusAction} values={{ id: x.id, status: 'suspended' }}>Suspend</ActionButton> : <ActionButton action={setUserStatusAction} values={{ id: x.id, status: 'active' }}>Re-activate</ActionButton>)}
              </div>
            </li>) }))} />
      </Section>
      {d.invites.length > 0 && <Section title="Invitations waiting"><Panel padded={false}><ul className="divide-y divide-line text-sm">{d.invites.map((i) => <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"><span>{i.email} · {i.role} · expires {fmtDate(i.expiresAt)}</span><ActionButton action={revokeInviteAction} values={{ id: i.id }}>Withdraw</ActionButton></li>)}</ul></Panel></Section>}
    </>
  );
}
