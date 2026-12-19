import { requireDraft } from "@/lib/server/access";
import { requireUser } from "@/lib/server/auth";
import { handle, json, type RouteCtx } from "@/lib/server/http";

type Ctx = RouteCtx<{ id: string }>;

export const GET = handle(async (req, ctx: Ctx) => {
  const user = requireUser(req);
  const { draft } = requireDraft(user, (await ctx.params).id);
  return json({ draft });
});
