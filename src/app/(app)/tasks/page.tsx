import { requireCan } from '@/server/auth/session';
import { tasksOverview, TASK_STATUS } from '@/server/business/tasks';
import { PageHeader, Ledger, Panel } from '@/components/page';
import { ActionButton, FormDialog } from '@/components/quick-form';
import { FilteredList } from '@/components/filtered-list';
import { StatusBadge } from '@/components/ui/badge';
import { createTaskAction, deleteTaskAction, setTaskStatusAction } from '@/app/actions/work';
import { fmtDate } from '@/lib/utils';

export const metadata = { title: 'Tasks' };
const COL: Record<(typeof TASK_STATUS)[number], string> = { todo: 'To do', doing: 'In progress', done: 'Done' };

export default async function TasksPage() {
  const u = await requireCan('tasks:manage');
  const d = await tasksOverview(u);
  return (
    <>
      <PageHeader title="Tasks" description="Work for the team that is not tied to a pickup or an invoice."
        actions={<FormDialog trigger="Add task" title="Add a task" action={createTaskAction} submit="Add task" fields={[{ name: 'title', label: 'Task', span: 2 }, { name: 'assigneeId', label: 'Who does it', type: 'select', options: d.team.map((x) => ({ value: x.id, label: x.name })) }, { name: 'dueDate', label: 'Due', type: 'date' }, { name: 'priority', label: 'Priority', type: 'select', required: true, value: 'normal', options: [{ value: 'low', label: 'Low' }, { value: 'normal', label: 'Normal' }, { value: 'high', label: 'High' }] }, { name: 'description', label: 'Details', type: 'textarea', rows: 3 }]} />} />
      <Ledger items={[{ label: 'To do', value: String(d.rows.filter((r) => r.status === 'todo').length) }, { label: 'In progress', value: String(d.rows.filter((r) => r.status === 'doing').length), tone: 'primary' }, { label: 'Overdue', value: String(d.rows.filter((r) => r.late).length), tone: d.rows.some((r) => r.late) ? 'danger' : undefined }, { label: 'Done', value: String(d.rows.filter((r) => r.status === 'done').length), tone: 'ok' }]} />
      <div className="mt-8">
        <FilteredList noun="task" placeholder="Search tasks" groups={TASK_STATUS.map((s) => ({ key: s, label: COL[s] }))}
          facets={[{ key: 'who', label: 'Assigned to' }]} toggles={[{ key: 'late', label: 'Overdue' }, { key: 'high', label: 'High priority' }]}
          sorts={[{ key: 'due', label: 'Due soonest', dir: 'asc' }, { key: 'title', label: 'Title', dir: 'asc' }]}
          items={d.rows.map((r) => ({ key: r.id, group: r.status, text: `${r.title} ${r.description ?? ''} ${r.who}`, facets: { who: r.who, late: r.late ? 'yes' : 'no', high: r.priority === 'high' ? 'yes' : 'no' }, sort: { due: r.dueDate ?? '9999-12-31', title: r.title }, node: (
              <Panel key={r.id}><div className="flex items-start justify-between gap-2"><p className="font-medium">{r.title}</p>{r.priority === 'high' && <StatusBadge status="high" />}</div>
                {r.description && <p className="mt-1 text-sm text-muted">{r.description}</p>}
                <p className="mt-2 text-sm text-muted">{r.who}{r.dueDate ? ` · due ${fmtDate(r.dueDate)}` : ''}{r.late ? <span className="font-semibold text-danger"> · overdue</span> : null}</p>
                <div className="mt-3 flex flex-wrap gap-2">{TASK_STATUS.filter((x) => x !== r.status).map((x) => <ActionButton key={x} action={setTaskStatusAction} values={{ id: r.id, status: x }}>{x === 'done' ? 'Mark done' : x === 'doing' ? 'Start' : 'Move back'}</ActionButton>)}<ActionButton action={deleteTaskAction} values={{ id: r.id }}>Remove</ActionButton></div></Panel>) }))} />
      </div>
    </>
  );
}
