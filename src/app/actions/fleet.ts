'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { formAction } from '@/server/action';
import type { SessionUser } from '@/server/auth/session';
import { createVehicle, expenseInput, inspectionInput, logExpense, submitInspection, updateVehicle, vehicleInput } from '@/server/fleet/vehicles';
import { cancelRoute, completeStop, planRoute, reoptimise, routeInput, startRoute } from '@/server/fleet/routes';
import { binInput, createBin, markEmptied, rotateBinKey } from '@/server/fleet/bins';
import { addDevice, createPlace, deletePlace, deviceInput, placeInput, removeDevice, rotateDeviceKey, setDeviceStatus, updatePlace } from '@/server/fleet/tracking';
import { INSPECTION_ITEMS } from '@/domain/routing';

const me = (u: SessionUser | null) => u!;
const touch = () => { revalidatePath('/fleet'); revalidatePath('/routes'); revalidatePath('/bins'); revalidatePath('/overview'); };

export const createVehicleAction = formAction({ perm: 'fleet:write', schema: vehicleInput, async run(i, u) { await createVehicle(me(u), i); touch(); return { message: 'Vehicle added.' }; } });
export const updateVehicleAction = formAction({ perm: 'fleet:write', schema: z.object({ id: z.string().uuid(), status: z.enum(['active', 'maintenance', 'retired']) }).passthrough(), async run(i, u, fd) {
  const body = Object.fromEntries([...fd.entries()].filter(([k, v]) => typeof v === 'string' && v !== '' && !k.startsWith('$')));
  await updateVehicle(me(u), i.id, body as never); touch(); revalidatePath(`/fleet/${i.id}`); return { message: 'Vehicle saved.' };
} });
export const logExpenseAction = formAction({ perm: 'fleet:write', schema: expenseInput, async run(i, u) { await logExpense(me(u), i); touch(); revalidatePath(`/fleet/${i.vehicleId}`); return { message: 'Cost recorded and posted to the books.' }; } });
export const inspectionAction = formAction({ schema: inspectionInput, async run(i, u, fd) {
  const items = Object.fromEntries(INSPECTION_ITEMS.map((x) => [x.key, fd.get(`i_${x.key}`) === 'true']));
  const r = await submitInspection(me(u), i.vehicleId, items, i.notes);
  touch(); revalidatePath(`/fleet/${i.vehicleId}`);
  return { message: r.passed ? 'Inspection passed.' : 'Inspection failed. The vehicle is off the road until it is serviced.' };
} });

export const planRouteAction = formAction({ perm: 'fleet:write', schema: routeInput, async run(i, u) { const r = await planRoute(me(u), i); touch(); redirect(`/routes/${r.id}`); } });
export const reoptimiseAction = formAction({ perm: 'fleet:write', schema: z.object({ routeId: z.string().uuid(), goal: z.enum(['shortest', 'fullest_first']) }), async run(i, u) { await reoptimise(me(u), i.routeId, i.goal); revalidatePath(`/routes/${i.routeId}`); return { message: 'Stops re-ordered.' }; } });
export const startRouteAction = formAction({ perm: 'routes:read', schema: z.object({ routeId: z.string().uuid() }), async run(i, u) { await startRoute(me(u), i.routeId); touch(); revalidatePath(`/routes/${i.routeId}`); return { message: 'Route started. Drive safely.' }; } });
export const completeStopAction = formAction({ perm: 'routes:read', schema: z.object({ stopId: z.string().uuid(), routeId: z.string().uuid(), outcome: z.enum(['done', 'skipped']) }), async run(i, u) { const r = await completeStop(me(u), i.stopId, i.outcome); touch(); revalidatePath(`/routes/${i.routeId}`); return { message: r.finished ? 'Route complete. Well done.' : i.outcome === 'done' ? 'Stop done.' : 'Stop skipped.' }; } });
export const cancelRouteAction = formAction({ perm: 'fleet:write', schema: z.object({ routeId: z.string().uuid() }), async run(i, u) { await cancelRoute(me(u), i.routeId); touch(); revalidatePath(`/routes/${i.routeId}`); return { message: 'Route cancelled.' }; } });

export const createBinAction = formAction({ perm: 'fleet:write', schema: binInput, async run(i, u) { const r = await createBin(me(u), i); touch(); return { message: `Bin ${r.bin.code} added.`, data: { key: r.key, code: r.bin.code } }; } });
export const rotateBinKeyAction = formAction({ perm: 'fleet:write', schema: z.object({ id: z.string().uuid() }), async run(i, u) { const r = await rotateBinKey(me(u), i.id); touch(); return { message: `New sensor key created for ${r.bin.code}.`, data: { key: r.key, code: r.bin.code } }; } });
export const emptyBinAction = formAction({ perm: 'fleet:write', schema: z.object({ id: z.string().uuid() }), async run(i, u) { await markEmptied(me(u), i.id); touch(); return { message: 'Bin marked as emptied.' }; } });

export const addDeviceAction = formAction({ perm: 'fleet:write', schema: deviceInput, async run(i, u) { const r = await addDevice(me(u), i); touch(); revalidatePath(`/fleet/${i.vehicleId}`); return { message: `Tracker ${r.device.code} added to ${r.reg}.`, data: { key: r.key, code: r.device.code } }; } });
export const rotateDeviceKeyAction = formAction({ perm: 'fleet:write', schema: z.object({ id: z.string().uuid() }), async run(i, u) { const r = await rotateDeviceKey(me(u), i.id); touch(); revalidatePath(`/fleet/${r.device.vehicleId}`); return { message: `New key created for tracker ${r.device.code}. The old key no longer works.`, data: { key: r.key, code: r.device.code } }; } });
export const setDeviceStatusAction = formAction({ perm: 'fleet:write', schema: z.object({ id: z.string().uuid(), vehicleId: z.string().uuid(), status: z.enum(['active', 'revoked']) }), async run(i, u) { await setDeviceStatus(me(u), i.id, i.status); revalidatePath(`/fleet/${i.vehicleId}`); return { message: i.status === 'revoked' ? 'Tracker switched off. Its key no longer works.' : 'Tracker switched back on.' }; } });
export const removeDeviceAction = formAction({ perm: 'fleet:write', schema: z.object({ id: z.string().uuid(), vehicleId: z.string().uuid() }), async run(i, u) { await removeDevice(me(u), i.id); revalidatePath(`/fleet/${i.vehicleId}`); return { message: 'Tracker removed.' }; } });

const placeId = z.object({ id: z.string().uuid() });
export const createPlaceAction = formAction({ perm: 'fleet:write', schema: placeInput, async run(i, u) { await createPlace(me(u), i); revalidatePath('/fleet/places'); revalidatePath('/fleet/live'); return { message: 'Place added.' }; } });
export const updatePlaceAction = formAction({ perm: 'fleet:write', schema: placeInput.extend(placeId.shape), async run(i, u) { await updatePlace(me(u), i.id, i); revalidatePath('/fleet/places'); revalidatePath('/fleet/live'); return { message: 'Place saved.' }; } });
export const deletePlaceAction = formAction({ perm: 'fleet:write', schema: placeId, async run(i, u) { await deletePlace(me(u), i.id); revalidatePath('/fleet/places'); revalidatePath('/fleet/live'); return { message: 'Place removed.' }; } });
