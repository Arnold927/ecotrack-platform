import { callbackSecret, processMpesaCallback, type StkCallback } from '@/server/integrations/mpesa';
import { safeEqual } from '@/server/crypto';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Daraja posts the result of a payment prompt here. The path carries a secret because Daraja does not sign requests. */
export async function POST(req: Request, { params }: { params: Promise<{ secret: string }> }) {
  const { secret } = await params;
  if (!safeEqual(secret, callbackSecret())) return new Response('Not found', { status: 404 });
  let body: StkCallback;
  try { body = (await req.json()) as StkCallback; } catch { return Response.json({ ResultCode: 1, ResultDesc: 'Bad request' }, { status: 400 }); }
  try {
    await processMpesaCallback(body);
  } catch (e) {
    console.error('[mpesa callback]', e);
    return Response.json({ ResultCode: 1, ResultDesc: 'Rejected' }, { status: 400 });
  }
  return Response.json({ ResultCode: 0, ResultDesc: 'Accepted' });
}
