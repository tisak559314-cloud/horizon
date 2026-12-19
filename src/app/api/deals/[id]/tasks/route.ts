import { requireDeal, requireUser } from "@/lib/server/auth";
import { handle, json, readJson, type RouteCtx } from "@/lib/server/http";
import { insertTask } from "@/lib/server/repos/tasks";
import { TaskCreateZ } from "@/lib/server/schemas";
import { tickOrg } from "@/lib/server/services/notifications";

type Ctx = RouteCtx<{ id: string }>;

export const POST = handle(async (req, ctx: Ctx) => {
  const user = requireUser(req);
  const deal = requireDeal(user, (await ctx.params).id);
  const body = await readJson(req, TaskCreateZ);
  const task = insertTask({
    dealId: deal.id,
    kind: body.kind ?? "custom",
    title: body.title,
    description: body.description ?? null,
    dueDate: body.dueDate,
    hard: false,
    status: "todo",
    responsible: body.responsible ?? null,
    docType: null,
    source: "user",
    dateBasis: null,
    order: 1000,
    completedAt: null,
  });
  await tickOrg(user.orgId);
  return json({ task }, { status: 201 });
});
