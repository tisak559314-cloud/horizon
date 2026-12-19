import { requireTask } from "@/lib/server/access";
import { requireUser } from "@/lib/server/auth";
import { conflict, handle, json, readJson, type RouteCtx } from "@/lib/server/http";
import { deleteTask, updateTask } from "@/lib/server/repos/tasks";
import { TaskPatchZ } from "@/lib/server/schemas";
import { tickOrg } from "@/lib/server/services/notifications";

type Ctx = RouteCtx<{ id: string }>;

/**
 * Status, responsible: any task of the user's org.
 * Title, due date: only the user's own tasks (source "user"). Engine and AI tasks are rebuilt from the LC on every
 * roadmap regeneration — an edited LC deadline would be silently overwritten (or, worse, trusted), so they are
 * changed by fixing the LC terms, not the task.
 */
export const PATCH = handle(async (req, ctx: Ctx) => {
  const user = requireUser(req);
  const { task } = requireTask(user, (await ctx.params).id);
  const body = await readJson(req, TaskPatchZ);
  if ((body.title !== undefined || body.dueDate !== undefined) && task.source !== "user") {
    throw conflict("Название и срок этой задачи берутся из аккредитива — исправьте условия LC", "engine_task");
  }
  const patch: Parameters<typeof updateTask>[1] = {};
  if (body.title !== undefined) patch.title = body.title;
  if (body.dueDate !== undefined) patch.dueDate = body.dueDate;
  if (body.responsible !== undefined) patch.responsible = body.responsible;
  if (body.status !== undefined) {
    patch.status = body.status;
    patch.completedAt = body.status === "done" ? (task.completedAt ?? new Date().toISOString()) : null;
  }
  const updated = updateTask(task.id, patch);
  if (body.dueDate !== undefined || body.status !== undefined) await tickOrg(user.orgId);
  return json({ task: updated });
});

/** Deletes one of the user's own tasks. Engine / AI tasks come from the LC and are regenerated — they stay. */
export const DELETE = handle(async (req, ctx: Ctx) => {
  const user = requireUser(req);
  const { task } = requireTask(user, (await ctx.params).id);
  if (task.source !== "user") {
    throw conflict("Задачу из аккредитива удалить нельзя — её можно отметить выполненной", "engine_task");
  }
  deleteTask(task.id);
  return json({ ok: true, id: task.id });
});
