import type { DocType, DocumentVersion, ExtractedFact, Fact, FactHistoryEntry, FactStatus } from "@/lib/types";
import { getDb } from "../db";
import { fromJson, newId, nowIso } from "../util";

/* ───────────── document versions ───────────── */

type DocRow = {
  id: string;
  deal_id: string;
  org_id: string;
  doc_type: DocType;
  document_key: string;
  label: string;
  version: number;
  previous_version_id: string | null;
  filename: string;
  mime_type: string;
  size_bytes: number;
  sha256: string;
  pages: number | null;
  issuer: string | null;
  source: DocumentVersion["source"];
  status: DocumentVersion["status"];
  status_message: string | null;
  extractor: DocumentVersion["extractor"];
  superseded: number;
  requested_doc_type: DocType | null;
  replaces_document_key: string | null;
  text_pages: string | null;
  warnings: string | null;
  created_at: string;
  created_by: string | null;
};

function toDoc(r: DocRow): DocumentVersion {
  return {
    id: r.id,
    dealId: r.deal_id,
    docType: r.doc_type,
    documentKey: r.document_key,
    label: r.label,
    version: r.version,
    previousVersionId: r.previous_version_id,
    filename: r.filename,
    mimeType: r.mime_type,
    sizeBytes: r.size_bytes,
    sha256: r.sha256,
    pages: r.pages,
    issuer: r.issuer,
    source: r.source,
    status: r.status,
    statusMessage: r.status_message,
    extractor: r.extractor,
    superseded: !!r.superseded,
    createdAt: r.created_at,
    createdBy: r.created_by,
  };
}

export interface DocInternal {
  doc: DocumentVersion;
  orgId: string;
  requestedDocType: DocType | null;
  replacesDocumentKey: string | null;
  textPages: string[];
  warnings: string[];
}

export function getDocInternal(id: string): DocInternal | null {
  const r = getDb().prepare("SELECT * FROM document_versions WHERE id = ?").get(id) as DocRow | undefined;
  if (!r) return null;
  return {
    doc: toDoc(r),
    orgId: r.org_id,
    requestedDocType: r.requested_doc_type,
    replacesDocumentKey: r.replaces_document_key,
    textPages: fromJson<string[]>(r.text_pages, []),
    warnings: fromJson<string[]>(r.warnings, []),
  };
}

export function getDoc(id: string): DocumentVersion | null {
  return getDocInternal(id)?.doc ?? null;
}

/** All versions of a deal, newest first. */
export function listDocs(dealId: string): DocumentVersion[] {
  return (
    getDb().prepare("SELECT * FROM document_versions WHERE deal_id = ? ORDER BY created_at DESC, rowid DESC").all(dealId) as DocRow[]
  ).map(toDoc);
}

/** Latest (non-superseded) ready documents of a deal. */
export function currentDocs(dealId: string): DocumentVersion[] {
  return listDocs(dealId).filter((d) => !d.superseded && d.status === "ready");
}

export function insertDoc(
  d: Omit<DocumentVersion, "id" | "createdAt"> & {
    orgId: string;
    requestedDocType?: DocType | null;
    replacesDocumentKey?: string | null;
    textPages?: string[];
  },
): DocumentVersion {
  const id = newId("doc_");
  getDb()
    .prepare(
      `INSERT INTO document_versions (id, deal_id, org_id, doc_type, document_key, label, version, previous_version_id, filename,
        mime_type, size_bytes, sha256, pages, issuer, source, status, status_message, extractor, superseded, requested_doc_type,
        replaces_document_key, text_pages, warnings, created_at, created_by)
       VALUES (@id, @dealId, @orgId, @docType, @documentKey, @label, @version, @previousVersionId, @filename, @mimeType, @sizeBytes,
        @sha256, @pages, @issuer, @source, @status, @statusMessage, @extractor, @superseded, @requestedDocType, @replacesDocumentKey,
        @textPages, NULL, @createdAt, @createdBy)`,
    )
    .run({
      id,
      dealId: d.dealId,
      orgId: d.orgId,
      docType: d.docType,
      documentKey: d.documentKey,
      label: d.label,
      version: d.version,
      previousVersionId: d.previousVersionId,
      filename: d.filename,
      mimeType: d.mimeType,
      sizeBytes: d.sizeBytes,
      sha256: d.sha256,
      pages: d.pages,
      issuer: d.issuer,
      source: d.source,
      status: d.status,
      statusMessage: d.statusMessage,
      extractor: d.extractor,
      superseded: d.superseded ? 1 : 0,
      requestedDocType: d.requestedDocType ?? null,
      replacesDocumentKey: d.replacesDocumentKey ?? null,
      textPages: d.textPages ? JSON.stringify(d.textPages) : null,
      createdAt: nowIso(),
      createdBy: d.createdBy,
    });
  return getDoc(id)!;
}

const DOC_COLS: Record<string, string> = {
  docType: "doc_type",
  documentKey: "document_key",
  label: "label",
  version: "version",
  previousVersionId: "previous_version_id",
  pages: "pages",
  issuer: "issuer",
  status: "status",
  statusMessage: "status_message",
  extractor: "extractor",
};

export function updateDoc(
  id: string,
  patch: Partial<DocumentVersion> & { textPages?: string[]; warnings?: string[] },
): DocumentVersion {
  const sets: string[] = [];
  const vals: unknown[] = [];
  for (const [k, col] of Object.entries(DOC_COLS)) {
    const v = (patch as Record<string, unknown>)[k];
    if (v !== undefined) {
      sets.push(`${col} = ?`);
      vals.push(v);
    }
  }
  if (patch.superseded !== undefined) {
    sets.push("superseded = ?");
    vals.push(patch.superseded ? 1 : 0);
  }
  if (patch.textPages !== undefined) {
    sets.push("text_pages = ?");
    vals.push(JSON.stringify(patch.textPages));
  }
  if (patch.warnings !== undefined) {
    sets.push("warnings = ?");
    vals.push(JSON.stringify(patch.warnings));
  }
  if (sets.length) getDb().prepare(`UPDATE document_versions SET ${sets.join(", ")} WHERE id = ?`).run(...vals, id);
  return getDoc(id)!;
}

export function deleteDocRow(id: string): void {
  getDb().prepare("DELETE FROM document_versions WHERE id = ?").run(id);
}

export function countDocsWithSha(orgId: string, sha256: string): number {
  return (
    getDb().prepare("SELECT COUNT(*) AS n FROM document_versions WHERE org_id = ? AND sha256 = ?").get(orgId, sha256) as { n: number }
  ).n;
}

/* ───────────── facts ───────────── */

type FactRow = {
  id: string;
  document_version_id: string;
  ord: number;
  field: Fact["field"];
  item_key: string | null;
  value_type: Fact["valueType"];
  raw_text: string | null;
  value: string | null;
  unit: string | null;
  page: number | null;
  bbox: string | null;
  quote: string | null;
  confidence: number | null;
  status: FactStatus;
  source: Fact["source"];
  confirmed_by: string | null;
  confirmed_at: string | null;
  note: string | null;
};

function toFact(r: FactRow): Fact {
  return {
    id: r.id,
    documentVersionId: r.document_version_id,
    field: r.field,
    itemKey: r.item_key,
    valueType: r.value_type,
    rawText: r.raw_text,
    value: fromJson<Fact["value"]>(r.value, null),
    unit: r.unit,
    page: r.page,
    bbox: fromJson<Fact["bbox"]>(r.bbox, null),
    quote: r.quote,
    confidence: r.confidence,
    status: r.status,
    source: r.source,
    confirmedBy: r.confirmed_by,
    confirmedAt: r.confirmed_at,
    note: r.note,
  };
}

export function listFacts(documentVersionId: string): Fact[] {
  return (
    getDb().prepare("SELECT * FROM facts WHERE document_version_id = ? ORDER BY ord, rowid").all(documentVersionId) as FactRow[]
  ).map(toFact);
}

export function getFact(id: string): Fact | null {
  const r = getDb().prepare("SELECT * FROM facts WHERE id = ?").get(id) as FactRow | undefined;
  return r ? toFact(r) : null;
}

export function insertFacts(
  documentVersionId: string,
  facts: Array<ExtractedFact & Partial<Pick<Fact, "confirmedBy" | "confirmedAt" | "note">>>,
): Fact[] {
  const db = getDb();
  const start =
    (db.prepare("SELECT COALESCE(MAX(ord), -1) AS m FROM facts WHERE document_version_id = ?").get(documentVersionId) as { m: number })
      .m + 1;
  const stmt = db.prepare(
    `INSERT INTO facts (id, document_version_id, ord, field, item_key, value_type, raw_text, value, unit, page, bbox, quote, confidence,
      status, source, confirmed_by, confirmed_at, note)
     VALUES (@id, @documentVersionId, @ord, @field, @itemKey, @valueType, @rawText, @value, @unit, @page, @bbox, @quote, @confidence,
      @status, @source, @confirmedBy, @confirmedAt, @note)`,
  );
  const ids: string[] = [];
  db.transaction(() => {
    facts.forEach((f, i) => {
      const id = newId("fact_");
      ids.push(id);
      stmt.run({
        id,
        documentVersionId,
        ord: start + i,
        field: f.field,
        itemKey: f.itemKey ?? null,
        valueType: f.valueType,
        rawText: f.rawText ?? null,
        value: JSON.stringify(f.value ?? null),
        unit: f.unit ?? null,
        page: f.page ?? null,
        bbox: f.bbox ? JSON.stringify(f.bbox) : null,
        quote: f.quote ?? null,
        confidence: f.confidence ?? null,
        status: f.status,
        source: f.source,
        confirmedBy: f.confirmedBy ?? null,
        confirmedAt: f.confirmedAt ?? null,
        note: f.note ?? null,
      });
    });
  })();
  return ids.map((id) => getFact(id)!);
}

export function updateFact(
  id: string,
  patch: Pick<Fact, "value" | "status"> & Partial<Pick<Fact, "rawText" | "note" | "confirmedBy" | "confirmedAt">>,
): Fact {
  const cur = getFact(id)!;
  getDb()
    .prepare(
      "UPDATE facts SET value = ?, status = ?, raw_text = ?, note = ?, confirmed_by = ?, confirmed_at = ?, source = ? WHERE id = ?",
    )
    .run(
      JSON.stringify(patch.value ?? null),
      patch.status,
      patch.rawText !== undefined ? patch.rawText : cur.rawText,
      patch.note !== undefined ? patch.note : cur.note,
      patch.confirmedBy !== undefined ? patch.confirmedBy : cur.confirmedBy,
      patch.confirmedAt !== undefined ? patch.confirmedAt : cur.confirmedAt,
      cur.source,
      id,
    );
  return getFact(id)!;
}

type HistRow = {
  id: string;
  fact_id: string;
  old_value: string | null;
  new_value: string | null;
  old_status: FactStatus;
  new_status: FactStatus;
  reason: string | null;
  user_id: string | null;
  at: string;
};

function toHist(r: HistRow): FactHistoryEntry {
  return {
    id: r.id,
    factId: r.fact_id,
    oldValue: fromJson(r.old_value, null),
    newValue: fromJson(r.new_value, null),
    oldStatus: r.old_status,
    newStatus: r.new_status,
    reason: r.reason,
    userId: r.user_id,
    at: r.at,
  };
}

export function insertFactHistory(e: Omit<FactHistoryEntry, "id" | "at">): FactHistoryEntry {
  const id = newId("fh_");
  getDb()
    .prepare(
      "INSERT INTO fact_history (id, fact_id, old_value, new_value, old_status, new_status, reason, user_id, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .run(id, e.factId, JSON.stringify(e.oldValue ?? null), JSON.stringify(e.newValue ?? null), e.oldStatus, e.newStatus, e.reason, e.userId, nowIso());
  return toHist(getDb().prepare("SELECT * FROM fact_history WHERE id = ?").get(id) as HistRow);
}

export function listFactHistory(factId: string): FactHistoryEntry[] {
  return (getDb().prepare("SELECT * FROM fact_history WHERE fact_id = ? ORDER BY at, rowid").all(factId) as HistRow[]).map(toHist);
}

export function listDocFactHistory(documentVersionId: string): FactHistoryEntry[] {
  return (
    getDb()
      .prepare(
        "SELECT h.* FROM fact_history h JOIN facts f ON f.id = h.fact_id WHERE f.document_version_id = ? ORDER BY h.at, h.rowid",
      )
      .all(documentVersionId) as HistRow[]
  ).map(toHist);
}
