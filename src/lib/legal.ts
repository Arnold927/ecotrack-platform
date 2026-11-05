import { supportEmail } from '@/lib/support';

/**
 * Who the privacy notice and terms are about. Set these in the environment (all optional):
 *   LEGAL_ENTITY_NAME  the name of the company that runs this service (defaults to EcoImpact)
 *   LEGAL_ADDRESS      its postal or physical address (left out of the notice when not set)
 *   LEGAL_EMAIL        where people send privacy requests (defaults to the support address, hello@ecoimpact.africa)
 */
export function legal(env: Record<string, string | undefined> = process.env) {
  const v = (k: string, fallback: string) => (env[k] ?? '').trim() || fallback;
  return { entity: v('LEGAL_ENTITY_NAME', 'EcoImpact'), address: v('LEGAL_ADDRESS', ''), email: v('LEGAL_EMAIL', supportEmail(env)) };
}
