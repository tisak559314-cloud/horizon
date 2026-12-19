import { requireDeal, requireUser } from "@/lib/server/auth";
import { handle, json, type RouteCtx } from "@/lib/server/http";
import { feesForDeal } from "@/lib/server/services/chat";

type Ctx = RouteCtx<{ id: string }>;

export const GET = handle(async (req, ctx: Ctx) => {
  const user = requireUser(req);
  const deal = requireDeal(user, (await ctx.params).id);
  return json(feesForDeal(deal));
});
