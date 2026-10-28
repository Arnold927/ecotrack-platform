'use client';
import { ActionForm, FormField, SubmitButton } from '@/components/action-form';
import { Textarea } from '@/components/ui/form';
import { Panel } from '@/components/page';
import { completeInspectionAction } from '@/app/actions/regulator';

export function InspectionForm({ inspectionId, items }: { inspectionId: string; items: string[] }) {
  return (
    <Panel>
      <ActionForm inlineError action={completeInspectionAction}>
        <input type="hidden" name="inspectionId" value={inspectionId} />
        <fieldset className="grid gap-2">
          <legend className="mb-1 text-lg font-bold display">What did you find?</legend>
          <p className="text-sm text-muted">Tick every requirement that was met. Anything left unticked counts against the site.</p>
          {items.map((label, idx) => (
            <label key={label} className="flex cursor-pointer items-start gap-3 rounded border border-line px-3 py-2.5 text-sm hover:bg-sunken has-[:checked]:border-ok/50 has-[:checked]:bg-ok-soft">
              <input type="checkbox" name={`check:${idx}`} className="mt-0.5 size-4 accent-[hsl(var(--primary))]" /> {label}
            </label>
          ))}
        </fieldset>
        <FormField name="findings" label="Findings"><Textarea rows={3} placeholder="What you saw on site" /></FormField>
        <FormField name="actions" label="Actions the operator must take" hint="Required unless every item was met."><Textarea rows={3} /></FormField>
        <SubmitButton variant="primary" pendingLabel="Saving">Record inspection</SubmitButton>
      </ActionForm>
    </Panel>
  );
}
