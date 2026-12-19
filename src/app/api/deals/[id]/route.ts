import { audit } from "@/lib/server/audit";
import { requireDeal, requireUser } from "@/lib/server/auth";
import { handle, json, readJson, type RouteCtx } from "@/lib/server/http";
import { deleteDeal, updateDeal } from "@/lib/server/repos/deals";
import { countDocsWithSha, listDocs } from "@/lib/server/repos/documents";
import { DealPatchZ } from "@/lib/server/schemas";
import { inputsChanged } from "@/lib/server/services/context";
import { dealDetail } from "@/lib/server/services/deals";
import { regenerateRoadmap } from "@/lib/server/services/roadmap";
import { tickOrg } from "@/lib/server/services/notifications";
import { deleteStoredFile } from "@/lib/server/storage";

type Ctx = RouteCtx<{ id: string }>;

export const GET = handle(async (req, ctx: Ctx) => {
  const user = requireUser(req);
  const deal = requireDeal(user, (await ctx.params).id);
  return json(dealDetail(deal));
});

export const PATCH = handle(async (req, ctx: Ctx) => {
  const user = requireUser(req);
  const deal = requireDeal(user, (await ctx.params).id);
  const body = await readJson(req, DealPatchZ);
  const updated = updateDeal(deal.id, { ...body, ...(body.title ? { titleAuto: false } : {}) });
  const affectsChecks = ["transportMode", "bankRole", "plannedShipmentDate", "plannedPresentationDate", "reportLanguage"].some(
    (k) => (body as Record<string, unknown>)[k] !== undefined,
  );
  if (affectsChecks) {
    inputsChanged(deal.id);
    if (body.plannedShipmentDate !== undefined || body.transportMode !== undefined || body.reportLanguage !== undefined) {
      await regenerateRoadmap(deal.id, { ai: false });
      await tickOrg(user.orgId);
    }
  }
  return json({ deal: updated });
});

export const DELETE = handle(async (req, ctx: Ctx) => {
  const user = requireUser(req);
  const deal = requireDeal(user, (await ctx.params).id);
  const shas = [...new Set(listDocs(deal.id).map((d) => d.sha256))];
  deleteDeal(deal.id);
  for (const sha of shas) if (countDocsWithSha(user.orgId, sha) === 0) deleteStoredFile(user.orgId, sha);
  audit({ orgId: user.orgId, userId: user.id, action: "deal.delete", entity: "deal", entityId: deal.id });
  return json({ ok: true });
});
