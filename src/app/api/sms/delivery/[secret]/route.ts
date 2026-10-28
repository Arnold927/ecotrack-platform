import { applyDeliveryReport, smsDeliverySecret, type DeliveryReport } from '@/server/integrations/sms';
import { safeEqual } from '@/server/crypto';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Africa's Talking posts a delivery report here for each message. The path carries a secret because the reports are not signed. */
export async function POST(req: Request, { params }: { params: Promise<{ secret: string }> }) {
  const { secret } = await params;
  if (!safeEqual(secret, smsDeliverySecret())) return new Response('Not found', { status: 404 });
  let r: DeliveryReport;
  try {
    const type = req.headers.get('content-type') ?? '';
    if (type.includes('json')) r = (await req.json()) as DeliveryReport;
    else { const f = await req.formData(); r = Object.fromEntries([...f.entries()].filter(([, v]) => typeof v === 'string')) as DeliveryReport; }
  } catch { return new Response('Bad request', { status: 400 }); }
  try { await applyDeliveryReport(r); } catch (e) { console.error('[sms delivery]', e); return new Response('Error', { status: 500 }); }
  return new Response('OK');   // always 200 for known and unknown ids so Africa's Talking does not retry forever
}
