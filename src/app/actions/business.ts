'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { formAction } from '@/server/action';
import { UserError } from '@/server/errors';
import type { SessionUser } from '@/server/auth/session';
import { clientInput, createClient, createInvoiceForClient, grantPortalAccess, planInput, remindOverdue, runBilling, savePlan, setClientStatus, updateClient } from '@/server/business/clients';
import { approveAndSend, discardDraftInvoice, draftEditInput, editDraft, resendInvoice, type SendSummary } from '@/server/finance/drafts';
import { approveBill, billInput, createBill, manualInvoiceInput, payBill, payBillInput, rejectBill, voidInvoice } from '@/server/finance/bills';
import { simulateMpesaResult, startMpesaPayment, checkMpesaPayment, stkInput } from '@/server/integrations/mpesa';
import { integrationInput, saveIntegration, PROVIDER_IDS } from '@/server/integrations/config';

const me = (u: SessionUser | null) => u!;
const id = z.object({ id: z.string().uuid() });
const finance = () => { revalidatePath('/finance'); revalidatePath('/finance/invoices'); revalidatePath('/finance/bills'); revalidatePath('/finance/ledger'); revalidatePath('/clients'); revalidatePath('/portal/invoices'); };

export const createClientAction = formAction({ perm: 'clients:write', schema: clientInput, async run(i, u) { await createClient(me(u), i); revalidatePath('/clients'); return { message: 'Client added.' }; } });
export const updateClientAction = formAction({ perm: 'clients:write', schema: clientInput.extend({ id: z.string().uuid() }), async run(i, u) { await updateClient(me(u), i.id, i); revalidatePath(`/clients/${i.id}`); revalidatePath('/clients'); return { message: 'Client saved.' }; } });
export const setClientStatusAction = formAction({ perm: 'clients:write', schema: z.object({ id: z.string().uuid(), status: z.enum(['active', 'paused', 'ended']) }), async run(i, u) { await setClientStatus(me(u), i.id, i.status); revalidatePath(`/clients/${i.id}`); revalidatePath('/clients'); return { message: `Client ${i.status === 'active' ? 'resumed' : i.status}.` }; } });
export const savePlanAction = formAction({ perm: 'clients:write', schema: planInput, async run(i, u) { await savePlan(me(u), i); revalidatePath('/clients'); return { message: 'Plan saved.' }; } });
export const grantPortalAction = formAction({ perm: 'clients:write', schema: z.object({ clientId: z.string().uuid(), email: z.string().email('Enter a valid email address.'), password: z.string().min(10, 'Use at least 10 characters.') }), async run(i, u) { await grantPortalAccess(me(u), i.clientId, i.email, i.password); revalidatePath(`/clients/${i.clientId}`); return { message: 'Portal access created. Share the sign-in details with the client.' }; } });
export const runBillingAction = formAction({ perm: 'finance:write', schema: z.object({ period: z.string().regex(/^\d{4}-\d{2}$/, 'Choose a month.') }), async run(i, u) {
  const r = await runBilling(me(u), i.period); finance();
  const left = `${r.skipped} client${r.skipped === 1 ? ' is' : 's are'} already billed, or have no plan or no pickups.`;
  return { message: r.created.length ? `Prepared ${r.created.length} draft invoice${r.created.length === 1 ? '' : 's'} for ${i.period}. Review them under Invoices, then approve and send.${r.skipped ? ` ${left}` : ''}` : `Nothing to bill for ${i.period}. ${left}` };
} });
export const remindOverdueAction = formAction({ perm: 'finance:write', schema: z.object({}), async run(_i, u) {
  const r = await remindOverdue(me(u));
  if (!r.sent && !r.failed) return { message: 'No overdue invoices have a phone number to message.' };
  const parts = [`${r.sent} reminder${r.sent === 1 ? '' : 's'} sent`]; if (r.failed) parts.push(`${r.failed} failed`); if (r.skipped) parts.push(`${r.skipped} skipped for a missing phone number`);
  return { message: `${parts.join(', ')}.` };
} });
export const createInvoiceAction = formAction({ perm: 'finance:write', schema: manualInvoiceInput, async run(i, u) { const inv = await createInvoiceForClient(me(u), i); finance(); return { message: `Invoice ${inv.number} issued.` }; } });

export const createBillAction = formAction({ perm: 'finance:write', schema: billInput, async run(i, u) { await createBill(me(u), i); finance(); return { message: 'Bill recorded. It needs approval before it can be paid.' }; } });
export const approveBillAction = formAction({ perm: 'finance:review', schema: z.object({ billId: z.string().uuid() }), async run(i, u) { const r = await approveBill(me(u), i.billId); finance(); return { message: r.status === 'approved' ? 'Approved. The bill can now be paid.' : r.needs ? `Approved. ${r.needs} more approval${r.needs === 1 ? ' is' : 's are'} needed.` : 'Approved.' }; } });
export const rejectBillAction = formAction({ perm: 'finance:review', schema: z.object({ billId: z.string().uuid() }), async run(i, u) { await rejectBill(me(u), i.billId); finance(); return { message: 'Bill rejected.' }; } });
export const payBillAction = formAction({ perm: 'finance:write', schema: payBillInput, async run(i, u) { await payBill(me(u), i); finance(); return { message: 'Payment recorded.' }; } });
export const voidInvoiceAction = formAction({ perm: 'finance:approve', schema: z.object({ invoiceId: z.string().uuid(), reason: z.string().min(5, 'Say why.').max(200) }), async run(i, u) { await voidInvoice(me(u), i.invoiceId, i.reason); finance(); return { message: 'Invoice voided and the ledger reversed.' }; } });

/** Payers include portal clients and producers, so the permission is checked inside startMpesaPayment against the invoice. */
export const startMpesaAction = formAction({ schema: stkInput, async run(i, u) { const r = await startMpesaPayment(me(u), i); finance(); revalidatePath('/portal'); return { message: r.message, data: { paymentId: r.paymentId, mode: r.mode } }; } });
export const simulateMpesaAction = formAction({ schema: z.object({ paymentId: z.string().uuid(), approve: z.enum(['true', 'false']) }), async run(i, u) { const r = await simulateMpesaResult(me(u), i.paymentId, i.approve === 'true'); finance(); revalidatePath('/portal'); revalidatePath('/enforcement'); revalidatePath('/epr/oversight'); return { message: r.status === 'applied' ? 'Payment received and matched to the invoice.' : r.status === 'failed' ? 'The customer cancelled, so nothing was charged.' : 'Already processed.' }; } });

export const checkMpesaAction = formAction({ schema: z.object({ paymentId: z.string().uuid() }), async run(i, u) { const r = await checkMpesaPayment(me(u), i.paymentId); if (r.status === 'applied') { finance(); revalidatePath('/portal'); } return { message: r.message, data: { status: r.status } }; } });

export const saveIntegrationAction = formAction({ perm: 'integrations:manage', schema: z.object({ provider: z.enum(PROVIDER_IDS), enabled: z.enum(['true', 'false']).optional() }).passthrough(), async run(i, u, fd) {
  const values: Record<string, string> = {};
  for (const [k, v] of fd.entries()) if (k.startsWith('f_') && typeof v === 'string') values[k.slice(2)] = v;
  await saveIntegration(me(u), integrationInput.parse({ provider: i.provider, enabled: i.enabled, values }));
  revalidatePath('/admin/integrations'); return { message: 'Integration saved.' };
} });
void id;

const sendMessage = (r: SendSummary) => {
  if (!r.approved) return r.skipped ? 'Those drafts were already sent or discarded.' : 'There are no drafts to send.';
  const parts = [`Approved and sent ${r.approved} invoice${r.approved === 1 ? '' : 's'}`];
  const how = [r.emailed && `${r.emailed} by email with the PDF`, r.texted && `${r.texted} by text`, r.portalOnly && `${r.portalOnly} in the client portal only`].filter(Boolean);
  if (how.length) parts.push(`(${how.join(', ')})`);
  let msg = parts.join(' ') + '.';
  if (r.noContact.length) msg += ` No email, phone or portal for: ${r.noContact.slice(0, 4).join(', ')}${r.noContact.length > 4 ? ` and ${r.noContact.length - 4} more` : ''}. Send ${r.noContact.length === 1 ? 'it' : 'them'} yourself.`;
  if (r.failed.length) msg += ` Could not send ${r.failed.map((f) => f.number).slice(0, 4).join(', ')}: ${r.failed[0].error}. They are issued; use Send again on the invoice.`;
  return msg;
};
export const approveInvoicesAction = formAction({ perm: 'finance:write', schema: z.object({ invoiceId: z.string().uuid().optional() }), async run(i, u) { const r = await approveAndSend(me(u), i.invoiceId ? [i.invoiceId] : undefined); finance(); return { message: sendMessage(r) }; } });
export const editDraftAction = formAction({ perm: 'finance:write', schema: draftEditInput, async run(i, u) { await editDraft(me(u), i); finance(); return { message: 'Draft saved. It has not been sent.' }; } });
export const discardDraftAction = formAction({ perm: 'finance:write', schema: z.object({ invoiceId: z.string().uuid(), reason: z.string().min(3, 'Say why.').max(200) }), async run(i, u) { await discardDraftInvoice(me(u), i.invoiceId, i.reason); finance(); return { message: 'Draft discarded. It will not be made again for that month.' }; } });
export const resendInvoiceAction = formAction({ perm: 'finance:write', schema: z.object({ invoiceId: z.string().uuid() }), async run(i, u) {
  const r = await resendInvoice(me(u), i.invoiceId); finance();
  if (r.status === 'failed') throw new UserError(`It could not be sent: ${r.error ?? 'the message was refused'}.`);
  if (r.channel === 'none') throw new UserError('This client has no email address, phone number or portal access to send to. Add one on the client page.');
  return { message: r.channel === 'email' ? 'Invoice emailed to the client.' : r.channel === 'sms' ? 'Text sent to the client.' : 'The client has been notified in their portal.' };
} });
