import { requireDeal, requireUser } from "@/lib/server/auth";
import { conflict, handle, json, readJson, type RouteCtx } from "@/lib/server/http";
import { insertAmendment, latestLc, nextAmendmentNumber } from "@/lib/server/repos/lc";
import { AmendmentCreateZ } from "@/lib/server/schemas";
import { inputsChanged } from "@/lib/server/services/context";
import type { LcAmendment } from "@/lib/types";

type Ctx = RouteCtx<{ id: string }>;

export const POST = handle(async (req, ctx: Ctx) => {
  const user = requireUser(req);
  const deal = requireDeal(user, (await ctx.params).id);
  if (!latestLc(deal.id)) throw conflict("Сначала загрузите аккредитив", "no_lc");
  const body = await readJson(req, AmendmentCreateZ);
  const amendment = insertAmendment({
    dealId: deal.id,
    number: nextAmendmentNumber(deal.id),
    date: body.date ?? null,
    status: "pending",
    text: body.text,
    changes: body.changes as LcAmendment["changes"],
    documentVersionId: null,
  });
  inputsChanged(deal.id);
  return json({ amendment }, { status: 201 });
});
