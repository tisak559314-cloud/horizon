import { requireAmendment } from "@/lib/server/access";
import { requireUser } from "@/lib/server/auth";
import { handle, json, readJson, type RouteCtx } from "@/lib/server/http";
import { setAmendmentStatus } from "@/lib/server/repos/lc";
import { AmendmentPatchZ } from "@/lib/server/schemas";
import { inputsChanged } from "@/lib/server/services/context";
import { tickOrg } from "@/lib/server/services/notifications";
import { regenerateRoadmap } from "@/lib/server/services/roadmap";

type Ctx = RouteCtx<{ id: string }>;

export const PATCH = handle(async (req, ctx: Ctx) => {
  const user = requireUser(req);
  const { amendment, deal } = requireAmendment(user, (await ctx.params).id);
  const { status } = await readJson(req, AmendmentPatchZ);
  const updated = setAmendmentStatus(amendment.id, status);
  if (status !== amendment.status) {
    inputsChanged(deal.id);
    await regenerateRoadmap(deal.id, { ai: false });
    await tickOrg(user.orgId);
  }
  return json({ amendment: updated });
});
