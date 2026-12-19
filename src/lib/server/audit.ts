import { getDb } from "./db";
import { newId, nowIso } from "./util";

export type AuditAction =
  | "document.read"
  | "document.download"
  | "document.upload"
  | "document.delete"
  | "fact.update"
  | "deal.delete"
  | "auth.login"
  | "auth.logout";

/**
 * Access journal (spec p.19: "журнал чтения и выгрузок"). Stores who/what/when only —
 * never file contents, extracted text or fact values.
 */
export function audit(opts: { orgId: string | null; userId: string | null; action: AuditAction; entity: string; entityId: string | null; detail?: string | null }): void {
  try {
    getDb()
      .prepare("INSERT INTO audit_log (id, org_id, user_id, action, entity, entity_id, detail, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run(newId("aud_"), opts.orgId, opts.userId, opts.action, opts.entity, opts.entityId, opts.detail ?? null, nowIso());
  } catch {
    /* audit must never break the request */
  }
}

export function listAudit(orgId: string, limit = 200): Array<{ action: string; entity: string; entityId: string | null; userId: string | null; at: string }> {
  return (
    getDb()
      .prepare("SELECT action, entity, entity_id, user_id, at FROM audit_log WHERE org_id = ? ORDER BY at DESC LIMIT ?")
      .all(orgId, limit) as Array<{ action: string; entity: string; entity_id: string | null; user_id: string | null; at: string }>
  ).map((r) => ({ action: r.action, entity: r.entity, entityId: r.entity_id, userId: r.user_id, at: r.at }));
}
