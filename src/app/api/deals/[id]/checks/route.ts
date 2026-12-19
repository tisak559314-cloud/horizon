import { requireDeal, requireUser } from "@/lib/server/auth";
import { handle, json, type RouteCtx } from "@/lib/server/http";
import { runCheck } from "@/lib/server/services/checks";

type Ctx = RouteCtx<{ id: string }>;

/** Synchronous check run. Same Idempotency-Key on the same deal → the same run (spec test 12). */
export const POST = handle(async (req, ctx: Ctx) => {
  const user = requireUser(req);
  const deal = requireDeal(user, (await ctx.params).id);
  const key = req.headers.get("idempotency-key");
  const { run, reused } = await runCheck(deal, user.id, key);
  return json({ run }, { status: reused ? 200 : 201, headers: reused ? { "Idempotent-Replayed": "true" } : {} });
});
