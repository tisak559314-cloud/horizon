import { requireTask } from "@/lib/server/access";
import { requireUser } from "@/lib/server/auth";
import { handle, json, readJson, type RouteCtx } from "@/lib/server/http";
import { updateTask } from "@/lib/server/repos/tasks";
import { TaskPatchZ } from "@/lib/server/schemas";
import { tickOrg } from "@/lib/server/services/notifications";

type Ctx = RouteCtx<{ id: string }>;

export const PATCH = handle(async (req, ctx: Ctx) => {
  const user = requireUser(req);
  const { task } = requireTask(user, (await ctx.params).id);
  const body = await readJson(req, TaskPatchZ);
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
