// Phase 98: who an application review task is with, and when it should be finished. Changes nothing about the decision:
// anyone allowed to decide still can, whoever the task is with.
import type { DatabaseClient } from '@/db/client';
import { staffLabel } from '@/lib/admin/staff-names';
import { istBusinessDate } from '@/lib/servicing/date-utils';

type Db = Pick<DatabaseClient, 'query'>;
export const TASK_ROLES = ['ADMIN', 'OPERATIONS', 'OPERATIONS_CHECKER'];
const MAX_DAYS = 90;

export async function taskDatesReady(db: Db): Promise<boolean> {
  return (await db.query(`SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'manual_review_tasks' AND column_name = 'due_on';`)).rows.length > 0;
}

/** People a task can be given to: active staff who may decide it. */
export async function taskPeople(db: Db, viewerUserId: number): Promise<Array<{ id: string; label: string }>> {
  return (await db.query<any>(`SELECT id, role, display_name FROM auth_users WHERE role = ANY($1::text[]) AND status = 'ACTIVE' ORDER BY id LIMIT 200;`, [TASK_ROLES])).rows
    .map((u) => ({ id: String(u.id), label: staffLabel(u.id, u.role, viewerUserId, u.display_name)! }));
}

export async function assignTask(tx: Db, p: { taskId: string; assignTo: unknown; dueOn: unknown; today?: string }): Promise<{ assignedUserId: string | null; dueOn: string | null }> {
  if (!(await taskDatesReady(tx))) throw new Error('SCHEMA_MISSING: This needs a database update (migration 085).');
  if (!/^\d{1,18}$/.test(p.taskId)) throw new Error('RECORD_NOT_FOUND: No such task.');
  const to = p.assignTo === null || p.assignTo === '' || p.assignTo === undefined ? null : String(p.assignTo);
  const due = p.dueOn === null || p.dueOn === '' || p.dueOn === undefined ? null : String(p.dueOn);
  const t = (await tx.query<any>(`SELECT resolved_at, to_char(due_on, 'YYYY-MM-DD') AS due_on FROM manual_review_tasks WHERE id = $1 FOR UPDATE;`, [p.taskId])).rows[0];
  if (!t) throw new Error('RECORD_NOT_FOUND: No such task.');
  if (t.resolved_at) throw new Error('RECORD_CHANGED: This task has already been decided.');
  if (to !== null) {
    const u = /^\d{1,18}$/.test(to) ? (await tx.query(`SELECT 1 FROM auth_users WHERE id = $1 AND role = ANY($2::text[]) AND status = 'ACTIVE';`, [to, TASK_ROLES])).rows[0] : null;
    if (!u) throw new Error('VALIDATION_ERROR: Choose an active person who can decide this task.');
  }
  // An overdue date may stay while the person changes; a new date can't be in the past.
  if (due !== null && due !== t.due_on) {
    const d = new Date(`${due}T00:00:00Z`);
    const today = p.today || istBusinessDate(new Date());
    if (!/^\d{4}-\d{2}-\d{2}$/.test(due) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== due) throw new Error('VALIDATION_ERROR: Enter a real date.');
    if (due < today) throw new Error('VALIDATION_ERROR: The date can\'t be in the past.');
    if (d.getTime() - Date.parse(`${today}T00:00:00Z`) > MAX_DAYS * 86_400_000) throw new Error(`VALIDATION_ERROR: Choose a date within ${MAX_DAYS} days.`);
  }
  await tx.query(`UPDATE manual_review_tasks SET assigned_user_id = $2, due_on = $3 WHERE id = $1;`, [p.taskId, to, due]);
  return { assignedUserId: to, dueOn: due };
}
