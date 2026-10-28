'use client';
import * as React from 'react';
import { ActionForm, FormField, SubmitButton } from '@/components/action-form';
import { Input, Textarea } from '@/components/ui/form';
import type { ActionState } from '@/server/action';

type Group = { id: string; title: string; items: { name: string; label: string; value: number }[] };

/**
 * The weights form. Values are held in state so a rejected save keeps what was typed, and each group shows its running total,
 * because the one rule that matters is that every group adds up to 100.
 */
export function RatingRulesForm({ action, groups, nextVersion }: { action: (prev: ActionState, fd: FormData) => Promise<ActionState>; groups: Group[]; nextVersion: number }) {
  const [vals, setVals] = React.useState<Record<string, string>>(() => Object.fromEntries(groups.flatMap((g) => g.items.map((i) => [i.name, String(i.value)]))));
  const total = (g: Group) => g.items.reduce((a, i) => a + (Number(vals[i.name]) || 0), 0);
  return (
    <ActionForm inlineError action={action} resetOnSuccess={false} className="gap-6">
      {groups.map((g) => {
        const sum = total(g), ok = sum === 100;
        return (
          <fieldset key={g.id} className="grid gap-3 sm:grid-cols-2">
            <legend className="mb-1 flex w-full flex-wrap items-baseline justify-between gap-2 text-sm font-semibold sm:col-span-2">
              <span>{g.title}</span>
              <span role="status" className={ok ? 'font-medium text-ok' : 'font-medium text-danger'}>{ok ? 'Adds up to 100' : `Adds up to ${sum}. It must be 100.`}</span>
            </legend>
            {g.items.map((i) => (
              <FormField key={i.name} name={i.name} label={i.label}>
                <Input type="text" inputMode="numeric" className="num" value={vals[i.name]} onChange={(e) => setVals((v) => ({ ...v, [i.name]: e.target.value }))} />
              </FormField>
            ))}
          </fieldset>
        );
      })}
      <FormField name="note" label="Why are the weights changing?" hint="Kept with the version and shown to everyone, so say it plainly.">
        <Textarea rows={3} />
      </FormField>
      <div><SubmitButton pendingLabel="Saving">{`Save as version ${nextVersion}`}</SubmitButton></div>
    </ActionForm>
  );
}
