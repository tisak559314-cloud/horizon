import { requireFact } from "@/lib/server/access";
import { audit } from "@/lib/server/audit";
import { requireUser } from "@/lib/server/auth";
import { handle, json, readJson, type RouteCtx } from "@/lib/server/http";
import { insertFactHistory, listFactHistory, updateFact } from "@/lib/server/repos/documents";
import { FactPatchZ } from "@/lib/server/schemas";
import { inputsChanged } from "@/lib/server/services/context";
import { nowIso } from "@/lib/server/util";

type Ctx = RouteCtx<{ id: string }>;

/** Human confirmation / correction of an extracted value. Records history; the original file is never changed. */
export const PATCH = handle(async (req, ctx: Ctx) => {
  const user = requireUser(req);
  const { fact, deal } = requireFact(user, (await ctx.params).id);
  const body = await readJson(req, FactPatchZ);
  const status = body.status ?? "confirmed";
  const confirming = status === "confirmed";
  const updated = updateFact(fact.id, {
    value: body.value,
    status,
    rawText: body.rawText,
    note: body.note,
    confirmedBy: confirming ? user.id : null,
    confirmedAt: confirming ? nowIso() : null,
  });
  insertFactHistory({
    factId: fact.id,
    oldValue: fact.value,
    newValue: updated.value,
    oldStatus: fact.status,
    newStatus: updated.status,
    reason: body.note ?? null,
    userId: user.id,
  });
  inputsChanged(deal.id);
  audit({ orgId: user.orgId, userId: user.id, action: "fact.update", entity: "fact", entityId: fact.id });
  return json({ fact: updated, history: listFactHistory(fact.id) });
});
