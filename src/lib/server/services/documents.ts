import path from "node:path";
import { classifyDocument, extractAmendment, extractDocumentFacts, extractLcTerms, extractText, type FileInput } from "@/lib/ai";
import type { DocType, DocumentVersion, ExtractedFact, User } from "@/lib/types";
import { HttpError } from "../http";
import { enqueue } from "../jobs";
import { getDeal, isTitleAuto, updateDeal } from "../repos/deals";
import {
  countDocsWithSha,
  deleteDocRow,
  getDocInternal,
  insertDoc,
  insertFacts,
  listDocs,
  updateDoc,
} from "../repos/documents";
import { clearDraftAttachment } from "../repos/drafts";
import { deleteAmendmentsByDocument, deleteLcByDocument, insertAmendment, insertLc, nextAmendmentNumber } from "../repos/lc";
import { deleteStoredFile, readStoredFile, storeFile } from "../storage";
import { newId, normLabel } from "../util";
import { inputsChanged, lcState } from "./context";
import { notify, tickOrg } from "./notifications";
import { regenerateRoadmap } from "./roadmap";

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

export const DOC_TYPES: DocType[] = [
  "LC", "LC_AMENDMENT", "INVOICE", "PACKING_LIST", "CMR", "CERT_ORIGIN", "BILL_OF_LADING", "AIR_WAYBILL", "INSURANCE", "INSPECTION", "OTHER",
];

const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** Detects the real file type from magic bytes (the browser-supplied mime is not trusted). */
export function sniffMime(buf: Buffer, filename: string): string | null {
  const ext = path.extname(filename).toLowerCase();
  if (buf.subarray(0, 5).toString("latin1") === "%PDF-") return "application/pdf";
  if (buf.length > 8 && buf[0] === 0x89 && buf.subarray(1, 4).toString("latin1") === "PNG") return "image/png";
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.length > 12 && buf.subarray(0, 4).toString("latin1") === "RIFF" && buf.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  if (buf.length > 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04 && ext === ".docx") return DOCX_MIME;
  if ([".txt", ".text", ".md", ""].includes(ext) || ext === ".csv") {
    if (buf.includes(0)) return null;
    try {
      new TextDecoder("utf-8", { fatal: true }).decode(buf);
      return "text/plain";
    } catch {
      return null;
    }
  }
  return null;
}

/** Throws HttpError for unsupported / too large / encrypted / corrupt files (spec p.15 step 1). */
export function validateUpload(buf: Buffer, filename: string): string {
  if (buf.length === 0) throw new HttpError(400, "empty_file", "Файл пустой");
  if (buf.length > MAX_UPLOAD_BYTES) throw new HttpError(413, "file_too_large", "Файл больше 20 МБ");
  const mime = sniffMime(buf, filename);
  if (!mime) throw new HttpError(415, "unsupported_type", "Поддерживаются PDF, PNG, JPG, WEBP, DOCX и TXT");
  if (mime === "application/pdf") {
    const tail = buf.subarray(Math.max(0, buf.length - 2048)).toString("latin1");
    if (!tail.includes("%%EOF")) throw new HttpError(422, "corrupt_file", "PDF повреждён или загружен не полностью");
    const scan = buf.length > 4_000_000 ? Buffer.concat([buf.subarray(0, 1_000_000), buf.subarray(buf.length - 1_000_000)]) : buf;
    if (/\/Encrypt\s*[\d<]/.test(scan.toString("latin1")))
      throw new HttpError(422, "encrypted_pdf", "PDF защищён паролем. Снимите защиту и загрузите файл снова");
  }
  return mime;
}

export function safeFilename(name: string): string {
  const base = path.basename(name || "document").replace(/[\u0000-\u001f\u007f"\\/]/g, "_").trim();
  return (base || "document").slice(0, 200);
}

function stem(filename: string): string {
  return path.basename(filename, path.extname(filename)).slice(0, 80);
}

/** Stores the file, creates a "processing" DocumentVersion and enqueues extraction. */
export function uploadDocument(opts: {
  user: User;
  dealId: string;
  buffer: Buffer;
  filename: string;
  docType?: DocType | null;
  replacesDocumentKey?: string | null;
}): DocumentVersion {
  const filename = safeFilename(opts.filename);
  const mime = validateUpload(opts.buffer, filename);
  if (opts.replacesDocumentKey) {
    const exists = listDocs(opts.dealId).some((d) => d.documentKey === opts.replacesDocumentKey);
    if (!exists) throw new HttpError(400, "bad_replaces", "Документ для замены не найден в этой сделке");
  }
  const { sha256, size } = storeFile(opts.user.orgId, opts.buffer);
  const doc = insertDoc({
    dealId: opts.dealId,
    orgId: opts.user.orgId,
    docType: opts.docType ?? "OTHER",
    documentKey: newId("dk_"),
    label: stem(filename),
    version: 1,
    previousVersionId: null,
    filename,
    mimeType: mime,
    sizeBytes: size,
    sha256,
    pages: null,
    issuer: null,
    source: "upload",
    status: "processing",
    statusMessage: null,
    extractor: null,
    superseded: false,
    createdBy: opts.user.id,
    requestedDocType: opts.docType ?? null,
    replacesDocumentKey: opts.replacesDocumentKey ?? null,
  });
  enqueue(
    `extract:${doc.id}`,
    () => processDocument(doc.id),
    async (err) => {
      if (!getDocInternal(doc.id)) return;
      const msg = err instanceof HttpError ? err.message : friendlyError(err);
      updateDoc(doc.id, { status: "error", statusMessage: msg });
    },
  );
  return doc;
}

function friendlyError(err: unknown): string {
  const m = err instanceof Error ? err.message : "";
  if (/password|encrypt/i.test(m)) return "Файл защищён паролем";
  if (/invalid pdf|corrupt|bad xref|unexpected end/i.test(m)) return "Файл повреждён — не удалось прочитать";
  return "Не удалось обработать документ. Попробуйте загрузить снова или введите данные вручную";
}

/**
 * Assigns version numbers: an explicit `replacesDocumentKey`, or an existing current document with the same type and
 * label (e.g. "PL-01"), makes this upload version N+1 and marks the previous one superseded.
 */
export function assignVersion(docId: string, docType: DocType, label: string, replacesKey: string | null): DocumentVersion {
  const me = getDocInternal(docId)!.doc;
  const others = listDocs(me.dealId).filter((d) => d.id !== docId && !d.superseded && d.status === "ready");
  let prev: DocumentVersion | undefined;
  if (replacesKey) {
    prev = others.filter((d) => d.documentKey === replacesKey).sort((a, b) => b.version - a.version)[0];
  }
  if (!prev && normLabel(label)) {
    prev = others.find((d) => d.docType === docType && normLabel(d.label) === normLabel(label));
  }
  if (prev) {
    updateDoc(prev.id, { superseded: true });
    return updateDoc(docId, { docType, label, documentKey: prev.documentKey, version: prev.version + 1, previousVersionId: prev.id });
  }
  return updateDoc(docId, { docType, label });
}

/** Background pipeline for one uploaded document version. */
export async function processDocument(docId: string): Promise<void> {
  const internal = getDocInternal(docId);
  if (!internal) return; // deleted meanwhile
  const { doc, orgId } = internal;
  const deal = getDeal(doc.dealId);
  if (!deal) return;
  const buffer = readStoredFile(orgId, doc.sha256);
  if (!buffer) throw new HttpError(500, "file_missing", "Файл не найден в хранилище");
  const file: FileInput = { buffer, mimeType: doc.mimeType, filename: doc.filename };
  const lang = deal.reportLanguage;

  const text = await extractText(file);
  updateDoc(docId, { textPages: text.pages, pages: text.pageCount || text.pages.length || null });

  const docType: DocType = internal.requestedDocType ?? (await classifyDocument(file, text.pages.join("\n")));
  let label = stem(doc.filename);
  let extractor: DocumentVersion["extractor"] = "text";
  let warnings: string[] = [];
  let issuer: string | null = null;

  if (docType === "LC") {
    const r = await extractLcTerms(file, lang);
    if (!getDocInternal(docId)) return;
    extractor = r.extractor;
    warnings = r.warnings ?? [];
    label = r.terms.lcNumber || label;
    insertLc({ dealId: deal.id, documentVersionId: docId, terms: r.terms, confirmed: false, confirmedBy: null });
    const patch: Parameters<typeof updateDeal>[1] = { lcNumber: r.terms.lcNumber ?? deal.lcNumber };
    if (isTitleAuto(deal.id) && r.terms.lcNumber) {
      patch.title = [r.terms.lcNumber, r.terms.applicant?.name].filter(Boolean).join(" · ");
    }
    if (r.terms.transportMode) patch.transportMode = r.terms.transportMode;
    if (deal.bankRole === "unknown" && r.terms.exporterBankRole && r.terms.exporterBankRole !== "unknown") patch.bankRole = r.terms.exporterBankRole;
    updateDeal(deal.id, patch);
  } else if (docType === "LC_AMENDMENT") {
    const base = lcState(deal.id).terms;
    if (!base) throw new HttpError(409, "no_lc", "Сначала загрузите аккредитив, затем изменение к нему");
    const r = await extractAmendment(file, base, lang);
    if (!getDocInternal(docId)) return;
    extractor = r.extractor;
    warnings = r.warnings ?? [];
    const number = r.number ?? nextAmendmentNumber(deal.id);
    insertAmendment({
      dealId: deal.id,
      number,
      date: r.date,
      status: "pending",
      text: r.text,
      changes: r.changes ?? {},
      documentVersionId: docId,
    });
    label = `${base.lcNumber ?? "LC"} AMD ${number}`;
  } else {
    const r = await extractDocumentFacts(docType, file, lang);
    if (!getDocInternal(docId)) return;
    extractor = r.extractor;
    warnings = r.warnings ?? [];
    issuer = r.issuer ?? null;
    label = r.label || label;
    insertFacts(docId, r.facts as ExtractedFact[]);
  }

  assignVersion(docId, docType, label, internal.replacesDocumentKey);
  updateDoc(docId, { status: "ready", statusMessage: warnings.length ? warnings.slice(0, 3).join(" · ").slice(0, 500) : null, extractor, issuer, warnings });
  inputsChanged(deal.id);

  if (lcState(deal.id).terms) {
    try {
      await regenerateRoadmap(deal.id, { ai: docType === "LC" });
    } catch {
      /* roadmap is best effort */
    }
    await tickOrg(deal.orgId);
  }

  if (doc.createdBy) {
    const final = getDocInternal(docId)!.doc;
    await notify({
      userId: doc.createdBy,
      dealId: deal.id,
      taskId: null,
      kind: "document_ready",
      title: lang === "ru" ? "Документ обработан" : lang === "uz" ? "Hujjat qayta ishlandi" : "Document processed",
      body: `${final.label} v${final.version} · ${final.filename}`,
      daysLeft: null,
      severity: "info",
      dedupeKey: `doc:${docId}:ready`,
      url: `/deals/${deal.id}/documents/${docId}`,
    });
  }
}

/** Deletes one version; the previous version becomes current again. */
export async function deleteDocument(docId: string): Promise<void> {
  const internal = getDocInternal(docId);
  if (!internal) return;
  const { doc, orgId } = internal;
  if (doc.previousVersionId && !doc.superseded) {
    const prev = getDocInternal(doc.previousVersionId);
    if (prev) updateDoc(prev.doc.id, { superseded: false });
  }
  const hadLc = deleteLcByDocument(docId) > 0;
  const hadAmd = deleteAmendmentsByDocument(docId) > 0;
  clearDraftAttachment(docId);
  deleteDocRow(docId);
  if (countDocsWithSha(orgId, doc.sha256) === 0) deleteStoredFile(orgId, doc.sha256);
  inputsChanged(doc.dealId);
  if (hadLc || hadAmd || lcState(doc.dealId).terms) {
    try {
      await regenerateRoadmap(doc.dealId, { ai: false });
    } catch {
      /* ignore */
    }
  }
}
