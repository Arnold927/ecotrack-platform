import { asc } from 'drizzle-orm';
import { requireCan } from '@/server/auth/session';
import { can } from '@/server/rbac';
import { db, t } from '@/db';
import { claudeStatus } from '@/server/ai/claude';
import { PageHeader, Section, Panel } from '@/components/page';
import { DataTable } from '@/components/data-table';
import { AiPanel } from '@/components/ai-panel';
import { adviseCarbonAction } from '@/app/actions/ai';

export const metadata = { title: 'Carbon estimate' };

export default async function CarbonPage() {
  const u = await requireCan('ai:use');
  const [factors, ai] = await Promise.all([db.select().from(t.emissionFactors).orderBy(asc(t.emissionFactors.label)), claudeStatus(u.orgId)]);
  return (
    <>
      <PageHeader title="Carbon estimate" description="Work out roughly how much greenhouse gas a recycling or composting plan would avoid, before the material is processed. Verified figures on processing batches always come from the factor table, never from the AI engine." />
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[26rem_minmax(0,1fr)]">
        <Panel>
          <h2 className="mb-3 text-xl">Plan an estimate</h2>
          <AiPanel action={adviseCarbonAction} submit="Estimate" connected={ai.connected} canConnect={can(u.role, 'integrations:manage')}
            intro="You get the factor-table figure straight away from the AI engine’s answer, next to the AI engine’s own planning estimate, a climate rating and the evidence a carbon buyer would ask for."
            fields={[
              { name: 'factorKey', label: 'Material recovered', type: 'select', required: true, value: factors[0]?.key, options: factors.map((f) => ({ value: f.key, label: f.label })) },
              { name: 'outputKg', label: 'Recovered weight (kg)', type: 'number', placeholder: '1,000' },
              { name: 'process', label: 'How it is processed', type: 'textarea', rows: 3, hint: 'Optional. For example: hand-sorted, baled and sold to a plastics converter in Mombasa.' },
            ]} />
        </Panel>
        <Section title="Factor table" description="Kilograms of CO₂-equivalent avoided for each kilogram recovered. These are indicative starting values: replace them with audited figures before you report externally." className="mt-0">
          <DataTable columns={[{ key: 'label', header: 'Material' }, { key: 'avoidedKgCo2ePerKg', header: 'kg CO₂e per kg', format: 'dec', align: 'right' }, { key: 'yieldPct', header: 'Typical yield %', format: 'int', align: 'right', hideBelow: 'md' }, { key: 'note', header: 'Note', hideBelow: 'lg' }]} rows={factors.map((f) => ({ ...f, id: f.id }))} />
        </Section>
      </div>
    </>
  );
}
