import { buildDraft, draftToFacts } from "@/lib/ai";
import { runChecks, type DocInput } from "@/lib/engine";
import type { Deal, DocType, DocumentVersion, DraftDocType, DraftDocument, DraftInput, Fact, LcTerms, User } from "@/lib/types";
import { HttpError } from "../http";
import { getDocInternal, insertDoc, insertFacts, updateDoc } from "../repos/documents";
import { getDraft, insertDraft, setDraftAttached } from "../repos/drafts";
import { storeFile } from "../storage";
import { newId, normLabel, nowIso } from "../util";
import { buildCheckInput } from "./checks";
import { currentShippingDocs, inputsChanged, lcState } from "./context";
import { assignVersion } from "./documents";
import { regenerateRoadmap } from "./roadmap";

function requireTerms(dealId: string): LcTerms {
  const { terms } = lcState(dealId);
  if (!terms) throw new HttpError(409, "no_lc", "Сначала загрузите аккредитив — черновик собирается по его условиям");
  return terms;
}

/**
 * Which current document a draft replaces (AI-1). Used by BOTH the pre-check and attach, over the same list
 * (current shipping documents in the same order), so the warnings describe the deal exactly as it will be after attach:
 * the document of that type with the same number, else the first current document of that type, else none (a new one).
 */
export function pickReplaced<T extends { docType: DocType; label: string; documentKey: string }>(docs: T[], docType: DocType, label: string): T | null {
  const same = docs.filter((d) => d.docType === docType);
  if (!same.length) return null;
  const key = normLabel(label);
  return (key ? same.find((d) => normLabel(d.label) === key) : undefined) ?? same[0];
}

/** Engine pre-check: current documents with the draft substituted for the document it replaces (pickReplaced). */
function draftWarnings(deal: Deal, draft: Omit<DraftDocument, "id" | "dealId" | "createdAt" | "attachedDocumentVersionId" | "warnings">, terms: LcTerms): string[] {
  try {
    const conv = draftToFacts(draft, terms);
    if (!["INVOICE", "PACKING_LIST", "CMR", "CERT_ORIGIN"].includes(conv.docType)) return [];
    const { input } = buildCheckInput(deal);
    const draftVersionId = "draft:" + newId();
    const facts: Fact[] = conv.facts.map((f, i) => ({
      ...f,
      id: `${draftVersionId}:f${i}`,
      documentVersionId: draftVersionId,
      confirmedBy: null,
      confirmedAt: null,
      note: null,
    }));
    const replaced = pickReplaced(input.documents, conv.docType, conv.label);
    const draftDoc: DocInput = {
      versionId: draftVersionId,
      docType: conv.docType,
      label: conv.label,
      version: replaced ? replaced.version + 1 : 1,
      documentKey: replaced?.documentKey ?? draftVersionId,
      facts,
    };
    input.documents = [...input.documents.filter((d) => d !== replaced), draftDoc];
    const result = runChecks(input);
    const msgs = result.findings
      .filter((f) => (f.status === "discrepancy" || f.status === "needs_review") && (f.affectedDocumentVersionIds.includes(draftVersionId) || f.refs.some((r) => r.documentVersionId === draftVersionId)))
      .map((f) => `${f.title}: ${f.message}`);
    return [...new Set(msgs)].slice(0, 20);
  } catch {
    return [];
  }
}

export async function createDraft(deal: Deal, docType: DraftDocType, input: DraftInput): Promise<DraftDocument> {
  const terms = requireTerms(deal.id);
  const draft = await buildDraft({ docType, terms, input, lang: deal.reportLanguage });
  const warnings = draftWarnings(deal, draft, terms);
  return insertDraft(deal.id, { ...draft, docType, input, warnings });
}

const escHtml = (s: unknown) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const num = (n: number | null | undefined) => (n === null || n === undefined ? "" : new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(n));

/** Static, script-free HTML rendering of a draft (stored as the "original" of a generated document). */
export function renderDraftHtml(d: DraftDocument): string {
  const isPacking = d.lines.some((l) => l.cartons !== undefined && l.cartons !== null);
  const head = isPacking
    ? ["Description", "Cartons", "PCS/CTN", "Quantity", "Net kg", "Gross kg"]
    : ["Description", "Quantity", "Unit", "Unit price", "Amount"];
  const rows = d.lines
    .map((l) =>
      isPacking
        ? [l.description, num(l.cartons), num(l.pcsPerCarton), num(l.quantity), num(l.netWeightKg), num(l.grossWeightKg)]
        : [l.description, num(l.quantity), l.unit ?? "", num(l.unitPrice), num(l.amount)],
    )
    .map((cells) => `<tr>${cells.map((c) => `<td>${escHtml(c)}</td>`).join("")}</tr>`)
    .join("");
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escHtml(d.title)} ${escHtml(d.number ?? "")}</title>
<style>body{font-family:Arial,Helvetica,sans-serif;font-size:12px;margin:32px;color:#0a0b10}h1{font-size:18px;letter-spacing:.04em}
table{border-collapse:collapse;width:100%;margin:12px 0}td,th{border:1px solid #888;padding:4px 6px;text-align:left;vertical-align:top}
.kv td:first-child{width:32%;font-weight:bold}.stmt{margin:6px 0;font-weight:bold}</style></head><body>
<h1>${escHtml(d.title)}</h1><p>No. ${escHtml(d.number ?? "—")} &nbsp; Date: ${escHtml(d.date ?? "—")}</p>
<table class="kv">${d.header.map((h) => `<tr><td>${escHtml(h.label)}</td><td>${escHtml(h.value).replace(/\n/g, "<br>")}</td></tr>`).join("")}</table>
${d.lines.length ? `<table><thead><tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table>` : ""}
${d.totals.length ? `<table class="kv">${d.totals.map((t) => `<tr><td>${escHtml(t.label)}</td><td>${escHtml(t.value)}</td></tr>`).join("")}</table>` : ""}
${d.statements.map((s) => `<p class="stmt">${escHtml(s)}</p>`).join("")}
${d.footer ? `<p>${escHtml(d.footer)}</p>` : ""}
</body></html>`;
}

/** Attaches a draft to the deal as a generated DocumentVersion (with facts). Idempotent per draft. */
export async function attachDraft(user: User, deal: Deal, draftId: string): Promise<DocumentVersion> {
  const draft = getDraft(draftId);
  if (!draft || draft.dealId !== deal.id) throw new HttpError(404, "not_found", "Черновик не найден");
  if (draft.attachedDocumentVersionId) {
    const existing = getDocInternal(draft.attachedDocumentVersionId);
    if (existing) return existing.doc;
  }
  const terms = requireTerms(deal.id);
  const conv = draftToFacts(draft, terms);
  const html = Buffer.from(renderDraftHtml(draft), "utf8");
  const { sha256, size } = storeFile(user.orgId, html);
  const filename = `${(conv.label || draft.title).replace(/[^\w.-]+/g, "_").slice(0, 80)}_draft.html`;
  const doc = insertDoc({
    dealId: deal.id,
    orgId: user.orgId,
    docType: conv.docType,
    documentKey: newId("dk_"),
    label: conv.label,
    version: 1,
    previousVersionId: null,
    filename,
    mimeType: "text/html",
    sizeBytes: size,
    sha256,
    pages: 1,
    issuer: null,
    source: "generated",
    status: "processing",
    statusMessage: null,
    extractor: "generated",
    superseded: false,
    createdBy: user.id,
  });
  const now = nowIso();
  insertFacts(
    doc.id,
    conv.facts.map((f) => ({ ...f, source: "generated" as const, confirmedBy: f.status === "confirmed" ? user.id : null, confirmedAt: f.status === "confirmed" ? now : null })),
  );
  // same choice as the pre-check: the draft becomes the next version of that document and supersedes it
  const replaced = pickReplaced(currentShippingDocs(deal.id).filter((d) => d.id !== doc.id), conv.docType, conv.label);
  assignVersion(doc.id, conv.docType, conv.label, replaced?.documentKey ?? null);
  const ready = updateDoc(doc.id, { status: "ready" });
  setDraftAttached(draft.id, doc.id);
  inputsChanged(deal.id);
  try {
    await regenerateRoadmap(deal.id, { ai: false });
  } catch {
    /* ignore */
  }
  return ready;
}
