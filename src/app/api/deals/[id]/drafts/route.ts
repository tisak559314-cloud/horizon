import { requireDeal, requireUser } from "@/lib/server/auth";
import { handle, json, readJson, type RouteCtx } from "@/lib/server/http";
import { DraftCreateZ } from "@/lib/server/schemas";
import { createDraft } from "@/lib/server/services/drafts";
import type { DraftInput } from "@/lib/types";

type Ctx = RouteCtx<{ id: string }>;

export const POST = handle(async (req, ctx: Ctx) => {
  const user = requireUser(req);
  const deal = requireDeal(user, (await ctx.params).id);
  const body = await readJson(req, DraftCreateZ);
  const draft = await createDraft(deal, body.docType, body.input as DraftInput);
  return json({ draft }, { status: 201 });
});
