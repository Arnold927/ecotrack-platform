import { supportEmail } from '@/lib/support';

/**
 * Who the privacy notice and terms are about. Set these in the environment:
 *   LEGAL_ENTITY_NAME  the registered name of the company that runs this service
 *   LEGAL_ADDRESS      its postal or physical address
 *   LEGAL_EMAIL        where people send privacy requests (defaults to the support address, hello@ecoimpact.africa)
 *   LEGAL_REVIEWED=1   hides the "draft" banner. Set it only after a lawyer has approved the wording.
 */
export function legal(env: Record<string, string | undefined> = process.env) {
  const v = (k: string, ph: string) => (env[k] ?? '').trim() || ph;
  const entity = v('LEGAL_ENTITY_NAME', '[Company legal name]');
  const address = v('LEGAL_ADDRESS', '[Company address]');
  const email = v('LEGAL_EMAIL', supportEmail(env));
  return { entity, address, email, reviewed: env.LEGAL_REVIEWED === '1', complete: ![entity, address, email].some((x) => x.startsWith('[')) };
}
