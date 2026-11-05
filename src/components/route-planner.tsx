'use client';
import * as React from 'react';
import { ActionForm, FormField, SubmitButton } from '@/components/action-form';
import { Input, Select } from '@/components/ui/form';
import { Dialog, DialogTrigger, DialogContent } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Route as RouteIcon } from 'lucide-react';
import type { ActionState } from '@/server/action';

type Opt = { id: string; label: string; sub?: string };
type Props = {
  action: (p: ActionState, fd: FormData) => Promise<ActionState>;
  vehicles: { id: string; label: string }[]; drivers: Opt[]; clients: Opt[]; bins: Opt[]; requests: Opt[];
  today: string; preselectBins?: string[]; trigger?: string;
};

function Checks({ name, items, empty, preselect = [] }: { name: string; items: Opt[]; empty: string; preselect?: string[] }) {
  if (!items.length) return <p className="text-sm text-muted">{empty}</p>;
  return (
    <ul className="grid max-h-44 gap-1 overflow-y-auto rounded-md border border-line p-2 scroll-thin">
      {items.map((o) => (
        <li key={o.id}><label className="flex cursor-pointer items-start gap-2 rounded px-1.5 py-1 text-sm hover:bg-sunken">
          <input type="checkbox" name={name} value={o.id} defaultChecked={preselect.includes(o.id)} className="mt-0.5 size-4 accent-[hsl(var(--primary))]" />
          <span>{o.label}{o.sub && <span className="block text-xs text-muted">{o.sub}</span>}</span>
        </label></li>
      ))}
    </ul>
  );
}

/** Pick vehicle, driver, date and stops. The server orders the stops and works out the distance. */
export function RoutePlanner({ action, vehicles, drivers, clients, bins, requests, today, preselectBins, trigger = 'Plan a route' }: Props) {
  const [open, setOpen] = React.useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button variant="primary"><RouteIcon /> {trigger}</Button></DialogTrigger>
      <DialogContent title="Plan a route" description="Choose who goes where. EcoImpact puts the stops in the best order and shows how many kilometres that saves.">
        <ActionForm inlineError action={action} className="sm:grid-cols-2" resetOnSuccess={false}>
          <FormField name="name" label="Route name" className="sm:col-span-2"><Input placeholder="Berbera morning run" /></FormField>
          <FormField name="plannedFor" label="Date"><Input type="date" defaultValue={today} /></FormField>
          <FormField name="vehicleId" label="Vehicle"><Select defaultValue="">{<option value="" disabled>Choose</option>}{vehicles.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}</Select></FormField>
          <FormField name="driverId" label="Driver"><Select defaultValue=""><option value="">Not assigned yet</option>{drivers.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}</Select></FormField>
          <FormField name="goal" label="Order stops for"><Select defaultValue="shortest"><option value="shortest">Shortest distance</option><option value="fullest_first">Fullest first</option></Select></FormField>
          {requests.length > 0 && <div className="sm:col-span-2"><p className="mb-1 text-sm font-medium">Pickup requests</p><Checks name="requestIds" items={requests} empty="" /></div>}
          <div className="sm:col-span-2"><p className="mb-1 text-sm font-medium">Clients</p><Checks name="clientIds" items={clients} empty="No clients with a location yet." /></div>
          <div className="sm:col-span-2"><p className="mb-1 text-sm font-medium">Smart bins</p><Checks name="binIds" items={bins} empty="No bins yet." preselect={preselectBins} /></div>
          <div className="sm:col-span-2"><SubmitButton pendingLabel="Planning">Plan route</SubmitButton></div>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}
