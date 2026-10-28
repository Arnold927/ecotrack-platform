import { requireCan } from '@/server/auth/session';
import { REPORT_TYPES } from '@/domain/regulation';
import { PageHeader, Panel } from '@/components/page';
import { ActionForm, FormField, SubmitButton } from '@/components/action-form';
import { Input, Select, Textarea } from '@/components/ui/form';
import { LocateField } from '@/components/locate-field';
import { submitReportAction } from '@/app/actions/regulator';

export const metadata = { title: 'Report a problem' };

export default async function ReportPage() {
  const u = await requireCan('citizen:report');
  return (
    <>
      <PageHeader title="Report a problem" description="It takes under a minute. We pass it to the county team and tell you when it is fixed." />
      <Panel className="mt-8 max-w-xl">
        <ActionForm inlineError action={submitReportAction} resetOnSuccess>
          <FormField name="type" label="What is the problem?"><Select defaultValue="illegal_dumping">{Object.entries(REPORT_TYPES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</Select></FormField>
          <FormField name="locationText" label="Where is it?" hint="A street, estate or landmark."><Input placeholder="Near the gate of Zimmerman Primary School" /></FormField>
          <LocateField />
          <FormField name="details" label="Anything else we should know?"><Textarea rows={3} /></FormField>
          <FormField name="contactPhone" label="Phone number" hint="Only used if the crew needs to find the spot."><Input type="tel" inputMode="tel" /></FormField>
          <div><SubmitButton pendingLabel="Sending">Send report</SubmitButton></div>
        </ActionForm>
      </Panel>
    </>
  );
}
