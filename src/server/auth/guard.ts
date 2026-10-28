import { can, type Permission } from '../rbac';

export class PermissionError extends Error {
  expose = true;
  constructor(message = 'You do not have permission to do this.') { super(message); }
}

/** Domain functions check permission themselves so no caller can forget to. */
export function ensure(user: { role: Parameters<typeof can>[0] }, perm: Permission) {
  if (!can(user.role, perm)) throw new PermissionError();
}
