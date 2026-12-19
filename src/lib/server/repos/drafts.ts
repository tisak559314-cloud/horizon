import type { DraftDocument } from "@/lib/types";
import { getDb } from "../db";
import { fromJson, newId, nowIso } from "../util";

type DraftRow = { id: string; deal_id: string; doc_type: string; data: string; attached_document_version_id: string | null; created_at: string };

function toDraft(r: DraftRow): DraftDocument {
  const data = fromJson<Omit<DraftDocument, "id" | "dealId" | "createdAt" | "attachedDocumentVersionId">>(r.data, {} as never);
  return {
    ...data,
    id: r.id,
    dealId: r.deal_id,
    attachedDocumentVersionId: r.attached_document_version_id,
    createdAt: r.created_at,
  };
}

export function getDraft(id: string): DraftDocument | null {
  const r = getDb().prepare("SELECT * FROM drafts WHERE id = ?").get(id) as DraftRow | undefined;
  return r ? toDraft(r) : null;
}

export function listDrafts(dealId: string): DraftDocument[] {
  return (getDb().prepare("SELECT * FROM drafts WHERE deal_id = ? ORDER BY created_at DESC, rowid DESC").all(dealId) as DraftRow[]).map(toDraft);
}

export function insertDraft(dealId: string, d: Omit<DraftDocument, "id" | "dealId" | "createdAt" | "attachedDocumentVersionId">): DraftDocument {
  const id = newId("drf_");
  getDb()
    .prepare("INSERT INTO drafts (id, deal_id, doc_type, data, attached_document_version_id, created_at) VALUES (?, ?, ?, ?, NULL, ?)")
    .run(id, dealId, d.docType, JSON.stringify(d), nowIso());
  return getDraft(id)!;
}

export function setDraftAttached(id: string, documentVersionId: string | null): DraftDocument {
  getDb().prepare("UPDATE drafts SET attached_document_version_id = ? WHERE id = ?").run(documentVersionId, id);
  return getDraft(id)!;
}

export function clearDraftAttachment(documentVersionId: string): void {
  getDb().prepare("UPDATE drafts SET attached_document_version_id = NULL WHERE attached_document_version_id = ?").run(documentVersionId);
}
