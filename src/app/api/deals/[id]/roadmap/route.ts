import { requireDeal, requireUser } from "@/lib/server/auth";
import { conflict, handle, json, type RouteCtx } from "@/lib/server/http";
import { lcState } from "@/lib/server/services/context";
import { tickOrg } from "@/lib/server/services/notifications";
import { regenerateRoadmap } from "@/lib/server/services/roadmap";

type Ctx = RouteCtx<{ id: string }>;

export const POST = handle(async (req, ctx: Ctx) => {
  const user = requireUser(req);
  const deal = requireDeal(user, (await ctx.params).id);
  if (!lcState(deal.id).terms) throw conflict("Сначала загрузите аккредитив", "no_lc");
  const tasks = await regenerateRoadmap(deal.id);
  await tickOrg(user.orgId);
  return json({ tasks });
});
