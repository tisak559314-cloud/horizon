import { requireDraft } from "@/lib/server/access";
import { requireUser } from "@/lib/server/auth";
import { handle, json, type RouteCtx } from "@/lib/server/http";
import { attachDraft } from "@/lib/server/services/drafts";

type Ctx = RouteCtx<{ id: string }>;

export const POST = handle(async (req, ctx: Ctx) => {
  const user = requireUser(req);
  const { draft, deal } = requireDraft(user, (await ctx.params).id);
  const document = await attachDraft(user, deal, draft.id);
  return json({ document }, { status: 201 });
});
