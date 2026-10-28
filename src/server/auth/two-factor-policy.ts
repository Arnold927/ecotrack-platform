import { ROLES, type Role } from '../rbac';

/** The people who can change settings, users and money. Two-step sign-in is suggested to them, never forced unless the operator chooses to. */
export const RECOMMENDED_ROLES: Role[] = ['administrator', 'platform_admin', 'accountant'];

/**
 * TWO_FACTOR_ROLES is a comma-separated list of roles that must use two-step sign-in, for example "administrator,accountant".
 * Not set, or set to nothing: it is optional for everyone. People turn it on for themselves from Your account, and from then on they
 * are asked for a code at every sign-in. Setting the list is how an operator makes it compulsory for some roles.
 * It is never compulsory in demo mode (DEMO_LOGINS=1), so the shared demo accounts keep working.
 */
export function requiredRoles(env: Record<string, string | undefined> = process.env): Role[] {
  const raw = env.TWO_FACTOR_ROLES;
  if (raw === undefined || env.DEMO_LOGINS === '1') return [];
  return raw.split(',').map((x) => x.trim()).filter((x): x is Role => (ROLES as readonly string[]).includes(x));
}
export const roleRecommendsTwoFactor = (role: Role) => RECOMMENDED_ROLES.includes(role);
export const roleRequiresTwoFactor = (role: Role, env: Record<string, string | undefined> = process.env) => requiredRoles(env).includes(role);
