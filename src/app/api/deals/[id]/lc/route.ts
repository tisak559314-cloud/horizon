import { z } from "zod";
import { requireDeal, requireUser } from "@/lib/server/auth";
import { handle, json, readJson, type RouteCtx } from "@/lib/server/http";
import { updateDeal, isTitleAuto } from "@/lib/server/repos/deals";
import { insertLc, latestLc } from "@/lib/server/repos/lc";
import { normalizeTerms, TermsZ } from "@/lib/server/schemas";
import { inputsChanged } from "@/lib/server/services/context";
import { tickOrg } from "@/lib/server/services/notifications";
import { regenerateRoadmap } from "@/lib/server/services/roadmap";

type Ctx = RouteCtx<{ id: string }>;
const Body = z.object({ terms: TermsZ, confirmed: z.boolean().optional() });

/** Manual edit / confirmation of LC terms → new LcVersion (the original file is never changed). */
export const PUT = handle(async (req, ctx: Ctx) => {
  const user = requireUser(req);
  const deal = requireDeal(user, (await ctx.params).id);
  const body = await readJson(req, Body);
  const prev = latestLc(deal.id);
  const terms = normalizeTerms(body.terms);
  const confirmed = body.confirmed ?? false;
  const lc = insertLc({
    dealId: deal.id,
    documentVersionId: prev?.documentVersionId ?? null,
    terms,
    confirmed,
    confirmedBy: confirmed ? user.id : null,
  });
  const patch: Parameters<typeof updateDeal>[1] = { lcNumber: terms.lcNumber ?? deal.lcNumber };
  if (isTitleAuto(deal.id) && terms.lcNumber) patch.title = [terms.lcNumber, terms.applicant?.name].filter(Boolean).join(" · ");
  updateDeal(deal.id, patch);
  inputsChanged(deal.id);
  await regenerateRoadmap(deal.id, { ai: !prev });
  await tickOrg(user.orgId);
  return json({ lc });
});
