import { requireDoc } from "@/lib/server/access";
import { audit } from "@/lib/server/audit";
import { requireUser } from "@/lib/server/auth";
import { handle, json, type RouteCtx } from "@/lib/server/http";
import { listDocFactHistory, listFacts } from "@/lib/server/repos/documents";
import { deleteDocument } from "@/lib/server/services/documents";

type Ctx = RouteCtx<{ versionId: string }>;

export const GET = handle(async (req, ctx: Ctx) => {
  const user = requireUser(req);
  const d = requireDoc(user, (await ctx.params).versionId);
  audit({ orgId: user.orgId, userId: user.id, action: "document.read", entity: "document", entityId: d.doc.id });
  return json({ document: d.doc, facts: listFacts(d.doc.id), history: listDocFactHistory(d.doc.id), text: d.textPages });
});

export const DELETE = handle(async (req, ctx: Ctx) => {
  const user = requireUser(req);
  const d = requireDoc(user, (await ctx.params).versionId);
  await deleteDocument(d.doc.id);
  audit({ orgId: user.orgId, userId: user.id, action: "document.delete", entity: "document", entityId: d.doc.id });
  return json({ ok: true });
});
