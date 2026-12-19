/**
 * Shared machinery for rules: input types, fact readers, finding builder.
 */
import type {
  Coverage, Deal, DocType, Fact, FieldKey, Finding, FindingRef, FindingStatus, Lang, LcAmendment, LcTerms, Responsible, RuleCode, Severity,
} from "../types";
import { isValidIso } from "./dates";
import { T } from "./messages";
import { parseDate, parseNumber, parseWeightKg, toKg } from "./normalize";

export const RULES_VERSION = "1.0.0";
export const RULE_MINOR = "1.0";

export interface DocInput {
  versionId: string;
  docType: DocType;
  label: string;
  version: number;
  documentKey: string;
  facts: Fact[];
}

export interface CheckInput {
  terms: LcTerms | null;
  lcConfirmed: boolean;
  lcLabel: string;
  lcVersionId: string | null;
  /** all amendments; only "accepted" are applied */
  amendments: LcAmendment[];
  /** latest non-superseded version of each document */
  documents: DocInput[];
  deal: Pick<Deal, "transportMode" | "bankRole" | "plannedPresentationDate" | "reportLanguage">;
  /** YYYY-MM-DD (Asia/Tashkent) */
  today: string;
  lang: Lang;
}

export interface Ctx {
  input: CheckInput;
  lang: Lang;
  terms: LcTerms | null;
  pending: LcAmendment[];
  applied: LcAmendment[];
  rejected: LcAmendment[];
  /** "LC-2026-001 (изм. №1)" */
  lcVersionLabel: string;
  docs: DocInput[];
  blocked: Map<RuleCode, { amendment: LcAmendment; fields: string[] }>;
  manualChecks: string[];
  notCovered: Array<{ docType: DocType; reason: string }>;
  /** set when a rule could not conclude because of unreadable / missing data */
  unreadable: boolean;
  factsById: Map<string, Fact>;
  /** filled by rule 02 */
  required: Coverage["required"];
  missing: DocType[];
}

/* ───────────── fact access ───────────── */

export type Read<T> =
  | { ok: true; value: T; fact: Fact }
  | { ok: false; reason: "absent" | "unreadable" | "missing" | "invalid"; fact: Fact | null };

export function findFact(doc: DocInput, field: FieldKey, itemKey: string | null = null): Fact | null {
  return doc.facts.find((f) => f.field === field && (itemKey == null ? f.itemKey == null : f.itemKey === itemKey)) ?? null;
}

/**
 * The field is printed on the document (read, unreadable or confirmed). A fact with status "missing" only says the
 * reader did not find it, so it must not make an optional check applicable (CF-1: CO net weight, CO LC reference,
 * invoice discount line). Use findFact() when you need the fact itself (refs), hasFact() for "does this apply?".
 */
export function hasFact(doc: DocInput, field: FieldKey, itemKey: string | null = null): boolean {
  const f = findFact(doc, field, itemKey);
  return f != null && f.status !== "missing";
}

/** The read failed only because the field is not on the document (no row, or an explicit "missing" row). */
export function notOnDocument(r: Read<unknown>): boolean {
  return !r.ok && (r.reason === "absent" || (r.reason === "missing" && r.fact?.status === "missing"));
}

function base(doc: DocInput, field: FieldKey, itemKey: string | null): Read<never> | Fact {
  const f = findFact(doc, field, itemKey);
  if (!f) return { ok: false, reason: "absent", fact: null };
  if (f.status === "unreadable") return { ok: false, reason: "unreadable", fact: f };
  if (f.status === "missing") return { ok: false, reason: "missing", fact: f };
  if (f.value == null || f.value === "") {
    if (f.rawText == null || f.rawText === "") return { ok: false, reason: "missing", fact: f };
  }
  return f;
}

function isRead(x: Read<never> | Fact): x is Read<never> {
  return (x as Read<never>).ok === false;
}

export function readNum(doc: DocInput, field: FieldKey, itemKey: string | null = null): Read<number> {
  const b = base(doc, field, itemKey);
  if (isRead(b)) return b;
  if (typeof b.value === "number" && Number.isFinite(b.value)) return { ok: true, value: b.value, fact: b };
  const p = parseNumber(String(b.value ?? b.rawText ?? ""));
  if (p.value == null || p.ambiguous) return { ok: false, reason: p.ambiguous ? "unreadable" : "invalid", fact: b };
  return { ok: true, value: p.value, fact: b };
}

/** Weight in kg (handles "21 t" raw text or unit "t"). */
export function readKg(doc: DocInput, field: FieldKey, itemKey: string | null = null): Read<number> {
  const b = base(doc, field, itemKey);
  if (isRead(b)) return b;
  if (typeof b.value === "number" && Number.isFinite(b.value)) return { ok: true, value: toKg(b.value, b.unit), fact: b };
  const p = parseWeightKg(String(b.value ?? b.rawText ?? ""));
  if (p.kg == null) return { ok: false, reason: p.ambiguous ? "unreadable" : "invalid", fact: b };
  if (p.ambiguous) {
    // no unit in the text: accept only if the fact carries a unit
    if (!b.unit) return { ok: false, reason: "unreadable", fact: b };
    const n = parseNumber(String(b.value ?? b.rawText ?? ""));
    if (n.value == null || n.ambiguous) return { ok: false, reason: "unreadable", fact: b };
    return { ok: true, value: toKg(n.value, b.unit), fact: b };
  }
  return { ok: true, value: p.kg, fact: b };
}

export function readText(doc: DocInput, field: FieldKey, itemKey: string | null = null): Read<string> {
  const b = base(doc, field, itemKey);
  if (isRead(b)) return b;
  const v = b.value != null && b.value !== "" ? String(b.value) : String(b.rawText ?? "");
  if (!v.trim()) return { ok: false, reason: "missing", fact: b };
  return { ok: true, value: v.trim(), fact: b };
}

export function readBool(doc: DocInput, field: FieldKey, itemKey: string | null = null): Read<boolean> {
  const b = base(doc, field, itemKey);
  if (isRead(b)) return b;
  if (typeof b.value === "boolean") return { ok: true, value: b.value, fact: b };
  const s = String(b.value ?? b.rawText ?? "").trim().toLowerCase();
  if (["true", "yes", "да", "ha", "1", "signed", "present"].includes(s)) return { ok: true, value: true, fact: b };
  if (["false", "no", "нет", "yo'q", "0", "absent"].includes(s)) return { ok: true, value: false, fact: b };
  return { ok: false, reason: "invalid", fact: b };
}

export function readDate(doc: DocInput, field: FieldKey, itemKey: string | null = null): Read<string> {
  const b = base(doc, field, itemKey);
  if (isRead(b)) return b;
  if (typeof b.value === "string" && isValidIso(b.value)) return { ok: true, value: b.value, fact: b };
  const p = parseDate(String(b.value ?? b.rawText ?? ""));
  if (!p.iso) return { ok: false, reason: p.ambiguous ? "unreadable" : "invalid", fact: b };
  return { ok: true, value: p.iso, fact: b };
}

/** Item keys present in a document (sorted numerically). */
export function itemKeys(doc: DocInput): string[] {
  const keys = new Set<string>();
  for (const f of doc.facts) if (f.itemKey != null && f.field.startsWith("item.")) keys.add(f.itemKey);
  return [...keys].sort((a, b) => Number(a) - Number(b) || a.localeCompare(b));
}

export function hasField(doc: DocInput, field: FieldKey): boolean {
  return doc.facts.some((f) => f.field === field);
}

export function docsOf(ctx: Ctx, ...types: DocType[]): DocInput[] {
  return ctx.docs.filter((d) => types.includes(d.docType));
}

export function docLabel(doc: DocInput): string {
  return `${doc.label} v${doc.version}`;
}

/* ───────────── refs ───────────── */

export function factRef(doc: DocInput, f: Fact | null, field?: string, itemKey?: string | null): FindingRef {
  return {
    documentVersionId: doc.versionId,
    docType: doc.docType,
    docLabel: docLabel(doc),
    field: f?.field ?? field ?? null,
    itemKey: f?.itemKey ?? itemKey ?? null,
    page: f?.page ?? null,
    quote: f?.quote ?? f?.rawText ?? null,
    value: f?.value ?? null,
    factId: f?.id ?? null,
  };
}

export function lcRef(ctx: Ctx, field: keyof LcTerms | string, value: string | number | boolean | null, quote?: string | null): FindingRef {
  const src = ctx.terms?.sources?.[field];
  return {
    documentVersionId: null,
    docType: "LC",
    docLabel: ctx.lcVersionLabel,
    field,
    itemKey: null,
    page: src?.page ?? null,
    quote: quote ?? src?.quote ?? null,
    value,
    factId: null,
  };
}

/* ───────────── finding builder ───────────── */

export interface FindingSpec {
  status: FindingStatus;
  severity?: Severity;
  title: string;
  message: string;
  action?: string | null;
  responsible?: Responsible | null;
  requirementQuote?: string | null;
  details?: Finding["details"];
  refs?: FindingRef[];
  affected?: string[];
}

export function mk(code: RuleCode, scope: string, s: FindingSpec): Finding {
  const key = `${code}:${scope}`;
  const severity: Severity =
    s.severity ?? (s.status === "discrepancy" ? "major" : s.status === "needs_review" ? "minor" : "info");
  return {
    id: `tmp:${key}`,
    key,
    ruleCode: code,
    ruleVersion: `${code}@${RULE_MINOR}`,
    status: s.status,
    severity,
    title: s.title,
    message: s.message,
    action: s.action ?? null,
    responsible: s.responsible ?? null,
    requirementQuote: s.requirementQuote ?? null,
    details: { ...(s.details ?? {}) },
    refs: s.refs ?? [],
    affectedDocumentVersionIds: [...new Set(s.affected ?? [])],
  };
}

/** Uniform "needs review because of a field" finding. Marks the context as having unreadable data. */
export function fieldReview(
  ctx: Ctx,
  code: RuleCode,
  scope: string,
  doc: DocInput,
  r: { ok: false; reason: string; fact: Fact | null },
  field: FieldKey,
  extra?: Partial<FindingSpec>,
): Finding {
  ctx.unreadable = true;
  return mk(code, scope, {
    status: "needs_review",
    severity: "major",
    title: T.needsFieldTitle(ctx.lang),
    message: T.needsFieldCheck(ctx.lang, field, docLabel(doc)),
    action: T.confirmFieldAction(ctx.lang),
    responsible: "manager",
    refs: [factRef(doc, r.fact, field)],
    details: { reason: r.reason, field },
    ...extra,
  });
}

/* ───────────── combining sub-checks into one finding ───────────── */

export interface Sub {
  status: FindingStatus;
  text: string;
  refs?: FindingRef[];
  details?: Record<string, unknown>;
}

const RANK: Record<FindingStatus, number> = { not_applicable: 0, ok: 1, needs_review: 2, discrepancy: 3 };

export function worst(subs: Sub[]): FindingStatus {
  return subs.reduce<FindingStatus>((w, s) => (RANK[s.status] > RANK[w] ? s.status : w), "ok");
}

/** Texts of the sub-checks with the worst status first. */
export function joinTexts(subs: Sub[]): string {
  return [...subs].sort((a, b) => RANK[b.status] - RANK[a.status]).map((s) => s.text).join(" ");
}

export function allRefs(subs: Sub[]): FindingRef[] {
  const out: FindingRef[] = [];
  const seen = new Set<string>();
  for (const s of subs)
    for (const r of s.refs ?? []) {
      const k = `${r.documentVersionId}|${r.field}|${r.itemKey}|${r.factId}`;
      if (!seen.has(k)) {
        seen.add(k);
        out.push(r);
      }
    }
  return out;
}

export function requiredDocsOf(ctx: Ctx, t: DocType) {
  return (ctx.terms?.requiredDocuments ?? []).filter((d) => d.docType === t);
}
