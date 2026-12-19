import { requireDoc } from "@/lib/server/access";
import { audit } from "@/lib/server/audit";
import { requireUser } from "@/lib/server/auth";
import { handle, notFound, type RouteCtx } from "@/lib/server/http";
import { readStoredFile } from "@/lib/server/storage";

type Ctx = RouteCtx<{ versionId: string }>;

/** Original bytes. Other orgs get the same 404 as a missing file (no filename leak). */
export const GET = handle(async (req, ctx: Ctx) => {
  const user = requireUser(req);
  const d = requireDoc(user, (await ctx.params).versionId);
  const buf = readStoredFile(d.orgId, d.doc.sha256);
  if (!buf) throw notFound("Документ не найден");
  const download = new URL(req.url).searchParams.get("download") === "1";
  audit({ orgId: user.orgId, userId: user.id, action: download ? "document.download" : "document.read", entity: "file", entityId: d.doc.id });
  const ascii = d.doc.filename.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  const headers: Record<string, string> = {
    "Content-Type": d.doc.mimeType === "text/plain" || d.doc.mimeType === "text/html" ? `${d.doc.mimeType}; charset=utf-8` : d.doc.mimeType,
    "Content-Length": String(buf.length),
    "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(d.doc.filename)}`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  };
  // Only Aniq's own document viewer may frame the file (next.config.ts leaves this route's CSP to us).
  // Generated HTML / text are shown in our own iframe: no scripts, no network.
  headers["Content-Security-Policy"] = d.doc.mimeType.startsWith("text/")
    ? "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox; frame-ancestors 'self'"
    : "frame-ancestors 'self'";
  return new Response(new Uint8Array(buf), { headers });
});
