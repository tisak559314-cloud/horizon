import { audit } from "@/lib/server/audit";
import { requireDeal, requireUser } from "@/lib/server/auth";
import { badRequest, handle, json, type RouteCtx } from "@/lib/server/http";
import { DocTypeZ } from "@/lib/server/schemas";
import { MAX_UPLOAD_BYTES, uploadDocument } from "@/lib/server/services/documents";
import { HttpError } from "@/lib/server/http";

type Ctx = RouteCtx<{ id: string }>;

export const POST = handle(async (req, ctx: Ctx) => {
  const user = requireUser(req);
  const deal = requireDeal(user, (await ctx.params).id);
  const len = Number(req.headers.get("content-length") || 0);
  if (len > MAX_UPLOAD_BYTES + 1024 * 1024) throw new HttpError(413, "file_too_large", "Файл больше 20 МБ");
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw badRequest("Ожидается multipart/form-data с полем file", "bad_form");
  }
  const file = form.get("file");
  if (!file || typeof file === "string") throw badRequest("Нет файла (поле file)", "no_file");
  const rawType = form.get("docType");
  const docType = typeof rawType === "string" && rawType && rawType !== "auto" ? DocTypeZ.parse(rawType) : null;
  const rk = form.get("replacesDocumentKey");
  const replacesDocumentKey = typeof rk === "string" && rk.trim() ? rk.trim() : null;
  const buffer = Buffer.from(await file.arrayBuffer());
  const document = uploadDocument({ user, dealId: deal.id, buffer, filename: file.name || "document", docType, replacesDocumentKey });
  audit({ orgId: user.orgId, userId: user.id, action: "document.upload", entity: "document", entityId: document.id });
  return json({ document }, { status: 201 });
});
