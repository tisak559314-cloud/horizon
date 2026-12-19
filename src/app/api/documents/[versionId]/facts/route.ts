import { requireDoc } from "@/lib/server/access";
import { requireUser } from "@/lib/server/auth";
import { handle, json, readJson, type RouteCtx } from "@/lib/server/http";
import { insertFacts } from "@/lib/server/repos/documents";
import { FactCreateZ } from "@/lib/server/schemas";
import { inputsChanged } from "@/lib/server/services/context";
import type { FieldKey } from "@/lib/types";
import { nowIso } from "@/lib/server/util";

type Ctx = RouteCtx<{ versionId: string }>;

/** Manually add a fact the extractor missed (status confirmed, source manual). */
export const POST = handle(async (req, ctx: Ctx) => {
  const user = requireUser(req);
  const d = requireDoc(user, (await ctx.params).versionId);
  const body = await readJson(req, FactCreateZ);
  const [fact] = insertFacts(d.doc.id, [
    {
      field: body.field as FieldKey,
      itemKey: body.itemKey ?? null,
      valueType: body.valueType,
      rawText: body.rawText,
      value: body.value,
      unit: body.unit ?? null,
      page: null,
      bbox: null,
      quote: null,
      confidence: 1,
      status: "confirmed",
      source: "manual",
      confirmedBy: user.id,
      confirmedAt: nowIso(),
      note: null,
    },
  ]);
  inputsChanged(d.deal.id);
  return json({ fact }, { status: 201 });
});
