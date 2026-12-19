import type { RoadmapTask } from "@/lib/types";
import { getDb } from "../db";
import { newId, nowIso } from "../util";
import { deleteNotificationsOfTask, releaseTaskReminders } from "./notifications";

type TaskRow = {
  id: string;
  deal_id: string;
  kind: RoadmapTask["kind"];
  title: string;
  description: string | null;
  due_date: string | null;
  hard: number;
  status: RoadmapTask["status"];
  responsible: RoadmapTask["responsible"];
  doc_type: RoadmapTask["docType"];
  source: RoadmapTask["source"];
  date_basis: string | null;
  ord: number;
  created_at: string;
  completed_at: string | null;
};

function toTask(r: TaskRow): RoadmapTask {
  return {
    id: r.id,
    dealId: r.deal_id,
    kind: r.kind,
    title: r.title,
    description: r.description,
    dueDate: r.due_date,
    hard: !!r.hard,
    status: r.status,
    responsible: r.responsible,
    docType: r.doc_type,
    source: r.source,
    dateBasis: r.date_basis,
    order: r.ord,
    createdAt: r.created_at,
    completedAt: r.completed_at,
  };
}

/** Ordered by due date (nulls last), then order. */
export function listTasks(dealId: string): RoadmapTask[] {
  return (
    getDb()
      .prepare("SELECT * FROM tasks WHERE deal_id = ? ORDER BY due_date IS NULL, due_date, ord, created_at")
      .all(dealId) as TaskRow[]
  ).map(toTask);
}

export function getTask(id: string): RoadmapTask | null {
  const r = getDb().prepare("SELECT * FROM tasks WHERE id = ?").get(id) as TaskRow | undefined;
  return r ? toTask(r) : null;
}

export function insertTask(t: Omit<RoadmapTask, "id" | "createdAt">): RoadmapTask {
  const id = newId("task_");
  getDb()
    .prepare(
      `INSERT INTO tasks (id, deal_id, kind, title, description, due_date, hard, status, responsible, doc_type, source, date_basis, ord, created_at, completed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      t.dealId,
      t.kind,
      t.title,
      t.description,
      t.dueDate,
      t.hard ? 1 : 0,
      t.status,
      t.responsible,
      t.docType,
      t.source,
      t.dateBasis,
      t.order,
      nowIso(),
      t.completedAt,
    );
  return getTask(id)!;
}

export function updateTask(id: string, patch: Partial<Omit<RoadmapTask, "id" | "dealId" | "createdAt">>): RoadmapTask {
  const cur = getTask(id)!;
  const n = { ...cur, ...patch };
  const db = getDb();
  db.transaction(() => {
    db.prepare(
      `UPDATE tasks SET kind = ?, title = ?, description = ?, due_date = ?, hard = ?, status = ?, responsible = ?, doc_type = ?, source = ?,
        date_basis = ?, ord = ?, completed_at = ? WHERE id = ?`,
    ).run(n.kind, n.title, n.description, n.dueDate, n.hard ? 1 : 0, n.status, n.responsible, n.docType, n.source, n.dateBasis, n.order, n.completedAt, id);
    // a moved date (user edit, or an amendment / new LC rebuilding the plan): reminders start over for the new date
    if ((n.dueDate ?? null) !== (cur.dueDate ?? null)) releaseTaskReminders(id);
  })();
  return getTask(id)!;
}

/** Deletes the task with its reminders in one transaction. */
export function deleteTask(id: string): void {
  const db = getDb();
  db.transaction(() => {
    deleteNotificationsOfTask(id);
    db.prepare("DELETE FROM tasks WHERE id = ?").run(id);
  })();
}
