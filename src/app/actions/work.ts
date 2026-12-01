'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { formAction } from '@/server/action';
import type { SessionUser } from '@/server/auth/session';
import { assignTicket, createPortalTicket, createTicket, portalTicketInput, rateInput, rateTicket, replyInput, replyTicket, setTicketStatus, statusInput, ticketInput } from '@/server/business/support';
import { broadcastInput, sendBroadcast } from '@/server/business/marketing';
import { createListing, listingInput, orderInput, orderPayInput, orderStatusInput, placeOrder, recordOrderPayment, setListingStatus, setOrderStatus } from '@/server/business/marketplace';
import { createTask, deleteTask, setTaskStatus, taskInput, TASK_STATUS } from '@/server/business/tasks';

const me = (u: SessionUser | null) => u!;
const support = (id?: string) => { revalidatePath('/support'); revalidatePath('/portal/support'); if (id) revalidatePath(`/support/${id}`); };
const market = () => { revalidatePath('/marketplace'); revalidatePath('/finance/invoices'); revalidatePath('/finance'); };

export const createTicketAction = formAction({ perm: 'support:manage', schema: ticketInput, async run(i, u) { const tk = await createTicket(me(u), i); support(); return { message: `Ticket ${tk.code} opened.` }; } });
export const createPortalTicketAction = formAction({ perm: 'portal:client', schema: portalTicketInput, async run(i, u) { const tk = await createPortalTicket(me(u), i); support(); return { message: `Ticket ${tk.code} sent. We will reply here.` }; } });
export const replyTicketAction = formAction({ schema: replyInput, async run(i, u) { await replyTicket(me(u), i); support(i.ticketId); return { message: 'Reply sent.' }; } });
export const setTicketStatusAction = formAction({ perm: 'support:manage', schema: statusInput, async run(i, u) { await setTicketStatus(me(u), i); support(i.id); return { message: `Marked ${i.status}.` }; } });
export const assignTicketAction = formAction({ perm: 'support:manage', schema: z.object({ id: z.string().uuid(), assigneeId: z.string().uuid().optional() }), async run(i, u) { await assignTicket(me(u), i.id, i.assigneeId ?? null); support(i.id); return { message: 'Assignment saved.' }; } });
export const rateTicketAction = formAction({ perm: 'portal:client', schema: rateInput, async run(i, u) { await rateTicket(me(u), i); support(i.id); return { message: 'Thank you for the feedback.' }; } });

export const sendBroadcastAction = formAction({ perm: 'marketing:manage', schema: broadcastInput, async run(i, u) {
  const r = await sendBroadcast(me(u), i); revalidatePath('/marketing');
  const word = i.channel === 'sms' ? 'accepted for sending' : 'notified';
  const parts = [`${r.delivered} ${word}`]; if (r.failed) parts.push(`${r.failed} failed (see the outbox on this page)`); if (r.skipped) parts.push(`${r.skipped} skipped for missing ${i.channel === 'sms' ? 'phone numbers' : 'portal accounts'}`);
  return { message: `${r.recipients} clients in this audience: ${parts.join(', ')}.${i.channel === 'sms' ? ' Delivery confirmations arrive from the network over the next few minutes.' : ''}` };
} });

export const createListingAction = formAction({ perm: 'marketplace:sell', schema: listingInput, async run(i, u) { await createListing(me(u), i); market(); return { message: 'Listing published.' }; } });
export const setListingStatusAction = formAction({ perm: 'marketplace:sell', schema: z.object({ id: z.string().uuid(), status: z.enum(['active', 'withdrawn']) }), async run(i, u) { await setListingStatus(me(u), i.id, i.status); market(); return { message: i.status === 'active' ? 'Listing is live again.' : 'Listing withdrawn.' }; } });
export const placeOrderAction = formAction({ perm: 'marketplace:browse', schema: orderInput, async run(i, u) { const o = await placeOrder(me(u), i); market(); revalidatePath('/fees'); return { message: `Order ${o.code} placed. The seller has been told, and the invoice is under Invoices to pay.` }; } });
export const setOrderStatusAction = formAction({ perm: 'marketplace:sell', schema: orderStatusInput, async run(i, u) { await setOrderStatus(me(u), i); market(); return { message: `Order ${i.status}.` }; } });
export const payOrderAction = formAction({ perm: 'marketplace:sell', schema: orderPayInput, async run(i, u) { await recordOrderPayment(me(u), i); market(); return { message: 'Payment recorded.' }; } });

export const createTaskAction = formAction({ perm: 'tasks:manage', schema: taskInput, async run(i, u) { await createTask(me(u), i); revalidatePath('/tasks'); return { message: 'Task added.' }; } });
export const setTaskStatusAction = formAction({ perm: 'tasks:manage', schema: z.object({ id: z.string().uuid(), status: z.enum(TASK_STATUS) }), async run(i, u) { await setTaskStatus(me(u), i.id, i.status); revalidatePath('/tasks'); return {}; } });
export const deleteTaskAction = formAction({ perm: 'tasks:manage', schema: z.object({ id: z.string().uuid() }), async run(i, u) { await deleteTask(me(u), i.id); revalidatePath('/tasks'); return { message: 'Task removed.' }; } });

import { cancelPickup, pickupRequestInput, requestPickup } from '@/server/portal';
const portal = () => { revalidatePath('/portal'); revalidatePath('/portal/pickups'); revalidatePath('/routes'); };
export const requestPickupAction = formAction({ perm: 'portal:client', schema: pickupRequestInput, async run(i, u) { await requestPickup(me(u), i); portal(); return { message: 'Request sent. We will confirm the date once it is scheduled.' }; } });
export const cancelPickupAction = formAction({ perm: 'portal:client', schema: z.object({ id: z.string().uuid() }), async run(i, u) { await cancelPickup(me(u), i.id); portal(); return { message: 'Request cancelled.' }; } });

import { redeemPoints } from '@/server/community';
export const redeemAction = formAction({ perm: 'citizen:report', schema: z.object({ rewardId: z.string().uuid() }), async run(i, u) { const r = await redeemPoints(me(u), i.rewardId); revalidatePath('/community'); revalidatePath('/community/rewards'); return { message: `${r.name} redeemed. Your code is ${r.code}. The county team will contact you to hand it over.` }; } });
