import 'server-only';
import { resolveIntegration } from '../integrations/config';

/**
 * What the invoice says about how to pay. If the issuer has M-Pesa connected, its paybill (with the invoice number as the account) or till;
 * otherwise how to reach them. Never invents a number: with neither, the line is empty.
 */
export async function payInstructions(org: { id: string; phone?: string | null; email?: string | null }, inv: { number: string }): Promise<string> {
  const cfg = await resolveIntegration(org.id, 'mpesa');
  if (cfg.mode === 'live') {
    const till = cfg.values.type === 'till';
    const code = till ? cfg.values.tillNumber : cfg.values.shortcode;
    if (code) return till ? `Pay by M-Pesa: Buy Goods, till number ${code}. Quote ${inv.number}.` : `Pay by M-Pesa: Paybill ${code}, account number ${inv.number}.`;
  }
  const reach = [org.phone && `call ${org.phone}`, org.email && `email ${org.email}`].filter(Boolean).join(' or ');
  return reach ? `To pay, or if anything looks wrong, ${reach}. Quote ${inv.number}.` : '';
}
