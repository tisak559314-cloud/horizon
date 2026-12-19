/**
 * Pure helpers for the deal workspace (no React): grouping documents, ordering findings,
 * coverage of required documents, value formatting. Safe to unit-test in Node.
 */
import type {
  CheckRun,
  DealDetail,
  DocType,
  DocumentVersion,
  DraftDocType,
  Fact,
  Finding,
  FindingStatus,
  Lang,
  LcAmendment,
  LcTerms,
  RoadmapTask,
  Severity,
} from "@/lib/types";
import { fmtDate, fmtNumber } from "@/lib/i18n";
import { weekdayName, weekdayShort } from "@/lib/engine/dates";

export type DealTab = "overview" | "documents" | "check";
export const DEAL_TABS: DealTab[] = ["overview", "documents", "check"];

export function parseTab(v: string | null | undefined): DealTab {
  return v === "documents" || v === "check" ? v : "overview";
}

/** Any document still being read → keep polling the deal. */
export function isProcessing(docs: DocumentVersion[]): boolean {
  return docs.some((d) => d.status === "processing" || d.status === "uploaded");
}

export interface DocGroup {
  documentKey: string;
  latest: DocumentVersion;
  /** Older versions, newest first. */
  older: DocumentVersion[];
}

/** Group all versions by documentKey; the newest version (highest number) leads; groups ordered by type then label. */
export function groupDocuments(docs: DocumentVersion[]): DocGroup[] {
  const map = new Map<string, DocumentVersion[]>();
  for (const d of docs) {
    const list = map.get(d.documentKey) ?? [];
    list.push(d);
    map.set(d.documentKey, list);
  }
  const groups: DocGroup[] = [];
  for (const [documentKey, list] of map) {
    list.sort((a, b) => b.version - a.version || b.createdAt.localeCompare(a.createdAt));
    groups.push({ documentKey, latest: list[0], older: list.slice(1) });
  }
  return groups.sort((a, b) => docTypeOrder(a.latest.docType) - docTypeOrder(b.latest.docType) || a.latest.label.localeCompare(b.latest.label));
}

const TYPE_ORDER: DocType[] = [
  "LC", "LC_AMENDMENT", "INVOICE", "PACKING_LIST", "CMR", "CERT_ORIGIN", "BILL_OF_LADING", "AIR_WAYBILL", "INSURANCE", "INSPECTION", "OTHER",
];
export function docTypeOrder(t: DocType): number {
  const i = TYPE_ORDER.indexOf(t);
  return i < 0 ? 99 : i;
}

/** Latest usable (not superseded, not failed) documents. */
export function activeDocuments(docs: DocumentVersion[]): DocumentVersion[] {
  return docs.filter((d) => !d.superseded && d.status !== "error");
}

export interface RequiredCoverageItem {
  id: string;
  docType: DocType;
  description: string;
  originals: number | null;
  copies: number | null;
  issuer: string | null;
  /** Latest version that satisfies the requirement, if any. */
  document: DocumentVersion | null;
}

/** Required documents of the LC (effective terms) matched against uploaded documents by type. */
export function requiredCoverage(terms: LcTerms | null, docs: DocumentVersion[]): RequiredCoverageItem[] {
  if (!terms) return [];
  const active = activeDocuments(docs);
  return terms.requiredDocuments.map((r) => ({
    id: r.id,
    docType: r.docType,
    description: r.description,
    originals: r.originals,
    copies: r.copies,
    issuer: r.issuer,
    document: active.find((d) => d.docType === r.docType) ?? null,
  }));
}

const STATUS_ORDER: Record<FindingStatus, number> = { discrepancy: 0, needs_review: 1, ok: 2, not_applicable: 3 };
const SEVERITY_ORDER: Record<Severity, number> = { critical: 0, major: 1, minor: 2, info: 3 };

/** discrepancy → needs_review → ok → not_applicable; inside a status: severity, then rule code. */
export function sortFindings(findings: Finding[]): Finding[] {
  return [...findings].sort(
    (a, b) =>
      STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
      SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
      a.ruleCode.localeCompare(b.ruleCode) ||
      a.key.localeCompare(b.key),
  );
}

export function isOpen(f: Finding): boolean {
  return f.status === "discrepancy" || f.status === "needs_review";
}

/** Earliest open hard deadline (today or later first; overdue ones count too). */
export function nextHardDeadline(tasks: RoadmapTask[], today: string): RoadmapTask | null {
  const hard = tasks.filter((t) => t.hard && t.dueDate && t.status !== "done");
  if (!hard.length) return null;
  const upcoming = hard.filter((t) => (t.dueDate as string) >= today).sort((a, b) => (a.dueDate as string).localeCompare(b.dueDate as string));
  if (upcoming.length) return upcoming[0];
  return hard.sort((a, b) => (b.dueDate as string).localeCompare(a.dueDate as string))[0];
}

/** Roadmap order: by due date (undated last), then by engine order. */
export function sortTasks(tasks: RoadmapTask[]): RoadmapTask[] {
  return [...tasks].sort((a, b) => {
    if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) return a.dueDate.localeCompare(b.dueDate);
    if (a.dueDate && !b.dueDate) return -1;
    if (!a.dueDate && b.dueDate) return 1;
    return a.order - b.order;
  });
}

/** LcTerms fields changed by accepted amendments (to mark them in the terms card). */
export function amendedFields(amendments: LcAmendment[]): Set<string> {
  const s = new Set<string>();
  for (const a of amendments) {
    if (a.status !== "accepted") continue;
    for (const k of Object.keys(a.changes ?? {})) s.add(k === "removeRequiredDocumentIds" ? "requiredDocuments" : k);
  }
  return s;
}

/** Facts grouped for the viewer: header facts (problems first) and line items by itemKey. */
export function groupFacts(facts: Fact[]): { header: Fact[]; items: Array<{ itemKey: string; facts: Fact[] }> } {
  const rank = (f: Fact) => (f.status === "unreadable" ? 0 : f.status === "missing" ? 1 : f.status === "extracted" ? 2 : 3);
  const header = facts.filter((f) => f.itemKey === null).sort((a, b) => rank(a) - rank(b));
  const map = new Map<string, Fact[]>();
  for (const f of facts) {
    if (f.itemKey === null) continue;
    const list = map.get(f.itemKey) ?? [];
    list.push(f);
    map.set(f.itemKey, list);
  }
  const items = [...map.entries()]
    .sort((a, b) => {
      const na = Number(a[0]);
      const nb = Number(b[0]);
      return Number.isFinite(na) && Number.isFinite(nb) ? na - nb : a[0].localeCompare(b[0]);
    })
    .map(([itemKey, list]) => ({ itemKey, facts: list.sort((a, b) => rank(a) - rank(b)) }));
  // line items with a problem go first
  items.sort((a, b) => Math.min(...a.facts.map(rank)) - Math.min(...b.facts.map(rank)));
  return { header, items };
}

/** Human value of a fact / ref: numbers with spaces, dates dd.mm.yyyy, booleans yes/no. */
export function formatValue(
  v: string | number | boolean | null | undefined,
  lang: Lang,
  yesNo: { yes: string; no: string },
  valueType?: string,
): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "boolean") return v ? yesNo.yes : yesNo.no;
  // uz reads numbers like ru («100 000»), whatever the browser's ICU data says
  if (typeof v === "number") return fmtNumber(v, lang === "uz" ? "ru" : lang, Number.isInteger(v) ? 0 : 2);
  if (valueType === "date" || /^\d{4}-\d{2}-\d{2}$/.test(v)) return fmtDate(v);
  return v;
}

/**
 * A finding's `details.reason` for people. The engine stores machine codes («missing», «no_dates»,
 * «not_required_by:LC v2»): known codes become words in the interface language, unknown codes are not shown.
 * A reason that already is a sentence (written by the engine in the deal's language) stays as it is.
 */
export function reasonText(reason: unknown, t: (k: string) => string): string | null {
  if (typeof reason !== "string" || !reason.trim()) return null;
  const code = /^([a-z][a-z0-9]*(?:_[a-z0-9]+)*)(?::.*)?$/.exec(reason.trim());
  if (!code) return reason;
  const key = `deal.check.reasonCode.${code[1]}`;
  const label = t(key);
  return label && label !== key ? label : null;
}

/**
 * What to warn about on a document that was read: the reader's own warning (stored as `statusMessage` on a ready
 * document — e.g. «the AI is unavailable, the text layer was used»), or, when the AI is on for this server but the
 * document was still read from the text layer, a plain «check the values» line. Null when there is nothing to say.
 */
export function extractionWarning(
  doc: Pick<DocumentVersion, "status" | "statusMessage" | "extractor">,
  aiEnabled: boolean,
  t: (k: string) => string,
): string | null {
  if (doc.status !== "ready") return null;
  const own = doc.statusMessage?.trim();
  if (own) return own;
  if (doc.extractor === "text" && aiEnabled) return t("deal.docs.textFallback");
  return null;
}

/** Run counters line used in history lists. */
export function runCounters(run: CheckRun): { ok: number; discrepancy: number; needs_review: number; not_applicable: number } {
  return run.result?.summary ?? { ok: 0, discrepancy: 0, needs_review: 0, not_applicable: 0 };
}

/** Pretty AI model name: "claude-opus-5-5" → "Claude Opus 5.5". */
export function prettyModel(model: string | null | undefined): string {
  if (!model) return "Claude";
  const m = /^claude-([a-z]+)-(\d+)-(\d+)/i.exec(model);
  if (!m) return model;
  return `Claude ${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}.${m[3]}`;
}

/** Latest LC document version of the deal (for "open source" links on LC refs). */
export function lcDocumentId(detail: Pick<DealDetail, "lc" | "documents">): string | null {
  if (detail.lc?.documentVersionId) return detail.lc.documentVersionId;
  const lcDoc = detail.documents.find((d) => d.docType === "LC" && !d.superseded);
  return lcDoc?.id ?? null;
}

/** Local storage key for manual-check ticks of a run (shared by the check tab and the printable report). */
export function manualChecksKey(runId: string): string {
  return `aniq_manual_${runId}`;
}

export function readManualChecks(runId: string): Record<number, boolean> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(manualChecksKey(runId));
    return raw ? (JSON.parse(raw) as Record<number, boolean>) : {};
  } catch {
    return {};
  }
}

/** Fired on window when manual-check ticks change (the readiness meter listens). */
export const MANUAL_CHECKS_EVENT = "aniq-manual-checks";

export function writeManualChecks(runId: string, v: Record<number, boolean>): void {
  try {
    window.localStorage.setItem(manualChecksKey(runId), JSON.stringify(v));
    window.dispatchEvent(new Event(MANUAL_CHECKS_EVENT));
  } catch {
    /* storage unavailable */
  }
}

/** Builder document type that can assemble a missing LC document (null when the builder cannot). */
export const BUILDER_TYPE: Partial<Record<DocType, DraftDocType>> = {
  INVOICE: "INVOICE",
  PACKING_LIST: "PACKING_LIST",
  CERT_ORIGIN: "CERT_ORIGIN_APPLICATION",
  CMR: "CMR_INSTRUCTIONS",
};

export function builderHref(dealId: string, docType: DocType): string | null {
  const type = BUILDER_TYPE[docType];
  return type ? `/deals/${encodeURIComponent(dealId)}/builder?type=${type}` : null;
}

export type ReadinessStepId = "lc" | "docs" | "run" | "open" | "manual";
export type ReadinessState = "done" | "partial" | "todo";

export interface ReadinessStep {
  id: ReadinessStepId;
  state: ReadinessState;
  /** numbers for the status text, e.g. documents 2 of 4 */
  a?: number;
  b?: number;
  /** sub-state used for the status text */
  note: "none" | "unconfirmed" | "confirmed" | "stale" | "fresh" | "count" | "noRun";
}

/**
 * «Готовность к подаче»: LC loaded & confirmed · required documents present · a fresh check · no open findings ·
 * manual checks (originals, signatures) ticked. `ticked` = number of ticked manual checks of the latest run.
 */
export function readinessSteps(detail: Pick<DealDetail, "lc" | "effectiveTerms" | "documents" | "latestRun">, ticked: number): ReadinessStep[] {
  const { lc, latestRun } = detail;
  const cov = requiredCoverage(detail.effectiveTerms, detail.documents);
  const present = cov.filter((c) => c.document).length;
  const result = latestRun?.status === "done" ? latestRun.result : null;
  const open = result ? result.summary.discrepancy + result.summary.needs_review : 0;
  const manualTotal = result?.coverage.manualChecks.length ?? 0;
  const ticks = Math.min(ticked, manualTotal);
  return [
    { id: "lc", state: lc ? (lc.confirmed ? "done" : "partial") : "todo", note: lc ? (lc.confirmed ? "confirmed" : "unconfirmed") : "none" },
    {
      id: "docs",
      state: cov.length > 0 && present === cov.length ? "done" : present > 0 ? "partial" : "todo",
      note: cov.length > 0 ? "count" : "none",
      a: present,
      b: cov.length,
    },
    { id: "run", state: result ? (latestRun!.stale ? "partial" : "done") : "todo", note: result ? (latestRun!.stale ? "stale" : "fresh") : "noRun" },
    { id: "open", state: result ? (open === 0 ? "done" : "todo") : "todo", note: result ? "count" : "noRun", a: open },
    {
      id: "manual",
      state: result ? (ticks >= manualTotal ? "done" : ticks > 0 ? "partial" : "todo") : "todo",
      note: result ? "count" : "noRun",
      a: ticks,
      b: manualTotal,
    },
  ];
}

/** Count of ticked boxes in a stored manual-checks JSON (as written by writeManualChecks). */
export function countTicks(raw: string | null): number {
  if (!raw) return 0;
  try {
    const v = JSON.parse(raw) as Record<string, boolean>;
    return Object.values(v).filter(Boolean).length;
  } catch {
    return 0;
  }
}

export const UPLOAD_MAX_MB = 20;

/** Doc types selectable on upload (LC_AMENDMENT included so MT707 can be uploaded explicitly). */
export const UPLOAD_DOC_TYPES: DocType[] = [
  "LC", "LC_AMENDMENT", "INVOICE", "PACKING_LIST", "CMR", "CERT_ORIGIN", "BILL_OF_LADING", "AIR_WAYBILL", "INSURANCE", "INSPECTION", "OTHER",
];

/** "100 000" / "12,5" → number; "" → null; anything else → NaN. Comma is a decimal separator (manual entry). */
export function parseUserNumber(v: string): number | null {
  const s = v.replace(/[\s\u00a0\u202f]/g, "").replace(",", ".");
  if (!s) return null;
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
}

/** Drop repeated references (same document, field, line, page and quote) — the engine may list a source twice. */
export function uniqueRefs<T extends { docLabel: string; field: string | null; itemKey: string | null; page: number | null; quote: string | null }>(refs: T[]): T[] {
  const seen = new Set<string>();
  return refs.filter((r) => {
    const k = [r.docLabel, r.field, r.itemKey, r.page, r.quote].join("\u0001");
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/* ───────────── primary action of the deal header ───────────── */

export type PrimaryActionId = "uploadLc" | "uploadDocs" | "check" | "toFinding" | "report";

/**
 * The one black action of the deal header, chosen from where the deal stands:
 * no LC → upload it · LC but no shipping documents → upload them · documents newer than the last check (or no
 * check yet) → run the check · open findings → go to the first one · all clear → the report for the bank.
 */
export function primaryAction(detail: Pick<DealDetail, "lc" | "documents" | "latestRun">): PrimaryActionId {
  if (!detail.lc) return "uploadLc";
  const shipping = activeDocuments(detail.documents).filter((d) => d.docType !== "LC" && d.docType !== "LC_AMENDMENT");
  if (shipping.length === 0) return "uploadDocs";
  const run = detail.latestRun;
  const result = run?.status === "done" ? run.result : null;
  if (!run || !result || run.stale) return "check";
  const open = result.summary.discrepancy + result.summary.needs_review;
  return open > 0 ? "toFinding" : "report";
}

/* ───────────── text helpers ───────────── */

const UNIT_RE = "(?:PCS|pcs|шт\\.?|dona|USD|EUR|RUB|UZS|сум|so'm|kg|кг|CTN|ctn|коробок|кор\\.|дн\\.|kun|days?|%)";

/**
 * Keeps numbers whole when a line wraps: «99 000» / «100 000 PCS» never break inside. Thousands separated by a
 * normal space get a narrow no-break space (U+202F); a number and its unit are joined with U+00A0.
 * Bare long integers next to a unit («100000 PCS») are grouped first.
 */
export function keepNumbers(text: string | null | undefined): string {
  if (!text) return "";
  return text
    .replace(new RegExp(`(?<![\\d.,:/-])(\\d{5,})(?=\\s?${UNIT_RE}(?![\\p{L}]))`, "gu"), (n) =>
      n.replace(/\B(?=(\d{3})+(?!\d))/g, " "),
    )
    .replace(/(\d)[  ](?=\d{3}(?!\d))/g, "$1 ")
    .replace(new RegExp(`(\\d) (?=${UNIT_RE}(?![\\p{L}]))`, "gu"), "$1 ");
}

function words(s: string): string[] {
  return s
    .toLowerCase()
    .replace(new RegExp("[^\\p{L}\\p{N}\\s]", "gu"), " ")
    .split(/\s+/)
    .filter((w) => w.length > 2);
}

/** true when `a` says the same as one of `others` (most of its words are there). Used to drop repeated advice. */
export function repeats(a: string, others: string[], threshold = 0.6): boolean {
  const wa = new Set(words(a));
  if (wa.size === 0) return false;
  return others.some((o) => {
    const wo = new Set(words(o));
    if (wo.size === 0) return false;
    let common = 0;
    for (const w of wa) if (wo.has(w)) common++;
    return common / Math.min(wa.size, wo.size) >= threshold;
  });
}

export interface PassedRuleGroup {
  ruleCode: string;
  /** "ok" — every finding of the rule passed; "not_applicable" — none applied; "mixed" — some of each */
  status: "ok" | "not_applicable" | "mixed";
  /** title of the first finding (used when the catalog has no name for the rule) */
  title: string;
  /** documents the rule looked at, each with the first page it was read on (LC refs only when nothing else) */
  docs: Array<{ label: string; page: number | null }>;
}

/**
 * The «Совпадает» list for paper: one line per rule (not one per finding) with the documents it covered —
 * «04 · Номера документов — INV-045 v1 (стр. 1), CO v1 (стр. 1)». Rules in code order.
 */
export function groupPassedByRule(findings: Finding[]): PassedRuleGroup[] {
  const groups = new Map<string, { list: Finding[] }>();
  for (const f of findings) {
    const g = groups.get(f.ruleCode) ?? { list: [] };
    g.list.push(f);
    groups.set(f.ruleCode, g);
  }
  return [...groups.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([ruleCode, { list }]) => {
      const ok = list.filter((f) => f.status === "ok").length;
      const status: PassedRuleGroup["status"] = ok === list.length ? "ok" : ok === 0 ? "not_applicable" : "mixed";
      const refs = uniqueRefs(list.flatMap((f) => f.refs));
      const shipping = refs.filter((r) => r.docType !== "LC" && r.docType !== "LC_AMENDMENT");
      const pages = new Map<string, number | null>();
      for (const r of shipping.length ? shipping : refs) {
        const cur = pages.get(r.docLabel);
        if (!pages.has(r.docLabel)) pages.set(r.docLabel, r.page);
        else if (r.page != null && (cur == null || r.page < cur)) pages.set(r.docLabel, r.page);
      }
      return { ruleCode, status, title: list[0].title, docs: [...pages.entries()].map(([label, page]) => ({ label, page })) };
    });
}

/** A CSS string literal for `content:` (quotes and backslashes escaped, no way out of the <style> block). */
export function cssContentString(s: string): string {
  return `"${s.replace(/[<>]/g, "").replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/[\r\n]+/g, " ")}"`;
}

/** «стр. {n} из {m}» → `"стр. " counter(page) " из " counter(pages)` for a page margin box. */
export function cssPageCounter(template: string): string {
  return template
    .split(/(\{n\}|\{m\})/)
    .filter((p) => p !== "")
    .map((p) => (p === "{n}" ? "counter(page)" : p === "{m}" ? "counter(pages)" : cssContentString(p)))
    .join(" ");
}

/** Document order for lists shown to the bank: LC, invoice, packing list, CMR, certificate, the rest. */
export function byDocOrder<T extends { docType: DocType }>(list: T[]): T[] {
  return [...list].sort((a, b) => docTypeOrder(a.docType) - docTypeOrder(b.docType));
}

/* ───────────── LC timeline («Шкала сроков») ───────────── */

export type TimelineMarkKey = "issue" | "shipment" | "presentation" | "expiry";
/** expiry is never «done»: past it reads «expired», or «closed» once the documents were presented */
export type TimelineMarkState = "past" | "upcoming" | "done" | "overdue" | "expired" | "closed";

export interface TimelineMark {
  key: TimelineMarkKey;
  date: string;
  /** 0…1 along the axis */
  pos: number;
  state: TimelineMarkState;
  /** days from today (negative = in the past) */
  days: number;
  /**
   * A second date the mark explains itself with: on «Отгрузка» at the actual shipment date — the LC's latest
   * shipment date («последний день 20.11»); on «Подача» at the legal last day — the earlier working day
   * recommended when that day is a weekend or holiday («лучше до пт 27.11»).
   */
  sub?: { kind: "latest" | "recommended"; date: string };
  /** «Отгрузка» only: the mark is the actual shipment (from the transport document), not the deadline. */
  shipped?: boolean;
  /** «Отгрузка» only: shipped after the latest shipment date by this many days. */
  lateBy?: number;
}

export interface TimelineDot {
  date: string;
  pos: number;
  done: boolean;
  hard: boolean;
  titles: string[];
}

export interface TimelineModel {
  start: string;
  end: string;
  marks: TimelineMark[];
  dots: TimelineDot[];
  today: { date: string; pos: number; clamped: "before" | "after" | null };
  /** presentation window: shipment → last presentation day */
  window: { from: number; to: number; days: number } | null;
}

function dayNum(iso: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86_400_000 : NaN;
}

/** Roadmap kinds that are the timeline's own marks (their hard tasks are not drawn twice). */
const MARK_KIND: Partial<Record<RoadmapTask["kind"], TimelineMarkKey>> = {
  shipment: "shipment",
  presentation: "presentation",
  expiry: "expiry",
};

const TRANSPORT_DOCS: DocType[] = ["CMR", "BILL_OF_LADING", "AIR_WAYBILL"];
/** computeDeadlines' «no actual shipment date yet» warning, in the three languages it is written in */
const NO_ACTUAL_SHIPMENT = ["Фактическая дата отгрузки ещё неизвестна", "Haqiqiy jo'natish sanasi hali noma'lum", "Actual shipment date is not known yet"];

/**
 * The date the goods were actually shipped (taken over by the carrier), or null while it is not known.
 * `deadlines.shipmentDate` is «actual or planned, else the latest shipment date»; it is the actual one only when a
 * transport document (CMR / B/L / AWB) is read and the date is not the deal's plan or the latest-date fallback.
 * When the server says where the date came from (`shipmentSource`), that wins.
 */
export function actualShipmentDate(detail: Pick<DealDetail, "deadlines" | "documents" | "deal">): string | null {
  const dl = detail.deadlines;
  if (!dl?.shipmentDate) return null;
  const source = (dl as { shipmentSource?: string | null }).shipmentSource;
  if (source !== undefined) return source === "actual" ? dl.shipmentDate : null;
  const transport = detail.documents.some((d) => !d.superseded && d.status === "ready" && TRANSPORT_DOCS.includes(d.docType));
  if (!transport) return null;
  if (detail.deal.plannedShipmentDate && dl.shipmentDate === detail.deal.plannedShipmentDate) return null;
  if (dl.warnings.some((w) => NO_ACTUAL_SHIPMENT.some((p) => w.startsWith(p)))) return null;
  return dl.shipmentDate;
}

/**
 * Positions of the LC dates on one axis: issue → shipment → last presentation day → expiry, plus today.
 * Dates come only from the LC terms (issue), computeDeadlines and roadmap tasks — nothing is invented.
 * «Отгрузка» stands at the actual shipment date once it is known (done when on time, late otherwise, the LC's
 * latest date as its sub-line), else at the latest shipment date. «Подача» stands at the legal last presentation
 * day — overdue days count from it — with the recommended earlier working day as its sub-line.
 * Today far outside the LC period sits at the edge (clamped) so the LC dates keep their room.
 * Dots: done tasks and hard deadlines that are not one of the marks, grouped by date, inside the axis range.
 */
export function timelineModel(
  deadlines: { latestShipmentDate: string | null; expiryDate: string | null; shipmentDate: string | null; lastPresentationDate: string | null; recommendedPresentationDate: string | null; presentationPeriodDays: number },
  issueDate: string | null,
  tasks: RoadmapTask[],
  today: string,
  /** actual shipment date (see actualShipmentDate); null while the goods are not shipped */
  actualShipment: string | null = null,
): TimelineModel | null {
  const latest = deadlines.latestShipmentDate;
  const shipped = actualShipment && !Number.isNaN(dayNum(actualShipment)) ? actualShipment : null;
  const last = deadlines.lastPresentationDate ?? deadlines.recommendedPresentationDate;
  const rec = deadlines.recommendedPresentationDate;
  const raw: Array<{ key: TimelineMarkKey; date: string | null }> = [
    { key: "issue", date: issueDate },
    { key: "shipment", date: shipped ?? latest },
    { key: "presentation", date: last },
    { key: "expiry", date: deadlines.expiryDate },
  ];
  const known = raw.filter((r): r is { key: TimelineMarkKey; date: string } => !!r.date && !Number.isNaN(dayNum(r.date)));
  if (known.length < 2) return null;
  const nums = known.map((r) => dayNum(r.date));
  const lcStart = Math.min(...nums);
  const lcEnd = Math.max(...nums);
  const span = Math.max(1, lcEnd - lcStart);
  const t = dayNum(today);
  const slack = span * 0.25;
  let clamped: "before" | "after" | null = null;
  let start = lcStart;
  let end = lcEnd;
  if (t > lcEnd) {
    if (t - lcEnd <= slack) end = t;
    else {
      clamped = "after";
      end = lcEnd + Math.max(1, span * 0.06);
    }
  } else if (t < lcStart) {
    if (lcStart - t <= slack) start = t;
    else {
      clamped = "before";
      start = lcStart - Math.max(1, span * 0.06);
    }
  }
  const total = Math.max(1, end - start);
  const pos = (n: number) => Math.min(1, Math.max(0, (n - start) / total));
  const toIso = (n: number) => new Date(n * 86_400_000).toISOString().slice(0, 10);

  const kindDone = (k: TimelineMarkKey) => tasks.some((x) => MARK_KIND[x.kind] === k && x.status === "done");
  const marks: TimelineMark[] = known
    .map((r) => {
      const n = dayNum(r.date);
      const days = n - t;
      let state: TimelineMarkState;
      const mark: Pick<TimelineMark, "sub" | "lateBy" | "shipped"> = {};
      if (r.key === "issue") state = days <= 0 ? "past" : "upcoming";
      // the expiry is a date, not a task: it passes («Истёк») or the LC is closed after presentation
      else if (r.key === "expiry") state = days < 0 ? (kindDone("presentation") ? "closed" : "expired") : "upcoming";
      // the goods are shipped: the mark is the fact, not the deadline — on time is done, after it is late
      else if (r.key === "shipment" && shipped) {
        const late = latest ? dayNum(shipped) - dayNum(latest) : 0;
        state = late > 0 ? "overdue" : "done";
        mark.shipped = true;
        if (late > 0) mark.lateBy = late;
        if (latest && latest !== shipped) mark.sub = { kind: "latest", date: latest };
      } else if (kindDone(r.key)) state = "done";
      else if (days < 0) state = "overdue";
      else state = "upcoming";
      if (r.key === "presentation" && rec && rec !== r.date) mark.sub = { kind: "recommended", date: rec };
      return { key: r.key, date: r.date, pos: pos(n), state, days, ...mark };
    })
    .sort((a, b) => a.pos - b.pos || raw.findIndex((r) => r.key === a.key) - raw.findIndex((r) => r.key === b.key));

  const byDate = new Map<string, TimelineDot>();
  for (const task of tasks) {
    if (!task.dueDate) continue;
    if (task.hard && MARK_KIND[task.kind]) continue;
    const done = task.status === "done";
    if (!done && !task.hard) continue;
    const n = dayNum(task.dueDate);
    if (Number.isNaN(n) || n < start || n > end) continue;
    const d = byDate.get(task.dueDate) ?? { date: task.dueDate, pos: pos(n), done: true, hard: false, titles: [] };
    d.done = d.done && done;
    d.hard = d.hard || task.hard;
    d.titles.push(task.title);
    byDate.set(task.dueDate, d);
  }
  const dots = [...byDate.values()].sort((a, b) => a.pos - b.pos);

  const shipN = deadlines.shipmentDate ? dayNum(deadlines.shipmentDate) : NaN;
  const lastN = deadlines.lastPresentationDate ? dayNum(deadlines.lastPresentationDate) : NaN;
  const window =
    !Number.isNaN(shipN) && !Number.isNaN(lastN) && lastN > shipN
      ? { from: pos(shipN), to: pos(lastN), days: deadlines.presentationPeriodDays }
      : null;

  return {
    start: toIso(start),
    end: toIso(end),
    marks,
    dots,
    today: { date: today, pos: clamped === "after" ? 1 : clamped === "before" ? 0 : pos(t), clamped },
    window,
  };
}

/**
 * Labels under the axis without overlaps: each label is `w` px wide, centred on its point and kept inside
 * [0, width]. Greedy lanes: a label goes into the first lane where it clears the previous one by `gap`.
 * Returns, per label, its lane and its left edge.
 */
export function assignLanes(xs: number[], w: number, width: number, gap = 12): Array<{ lane: number; left: number; align: "start" | "center" | "end" }> {
  const lanesRight: number[] = [];
  return xs.map((x) => {
    let left = x - w / 2;
    let align: "start" | "center" | "end" = "center";
    if (left < 0) {
      left = 0;
      align = "start";
    } else if (left + w > width) {
      left = Math.max(0, width - w);
      align = "end";
    }
    let lane = lanesRight.findIndex((r) => left >= r + gap);
    if (lane < 0) {
      lane = lanesRight.length;
      lanesRight.push(0);
    }
    lanesRight[lane] = left + w;
    return { lane, left, align };
  });
}

/* ───────────── deal texts in another language than the interface ───────────── */

type Tri3 = Record<Lang, string>;

/** Pieces of the engine's date basis lines («18.11 + 10 дн. = 28.11 (суббота) → подать до пт 27.11»). Longest first. */
const BASIS_TOKENS: Tri3[] = [
  { ru: "последняя дата отгрузки", uz: "oxirgi jo'natish sanasi", en: "latest shipment date" },
  { ru: "фактическая отгрузка", uz: "haqiqiy jo'natish", en: "actual shipment" },
  { ru: "плановая отгрузка", uz: "rejali jo'natish", en: "planned shipment" },
  { ru: "банк. дн.", uz: "bank kuni", en: "banking days" },
  { ru: "условие LC", uz: "LC sharti", en: "LC term" },
  { ru: "подать до", uz: "topshirish", en: "present by" },
  { ru: "сегодня", uz: "bugun", en: "today" },
  { ru: "дн.", uz: "kun", en: "days" },
  // weekdays (full, then short), Sunday first — taken from the engine so the words match exactly
  ...[0, 1, 2, 3, 4, 5, 6].map((i) => {
    const iso = `2026-12-${String(20 + i).padStart(2, "0")}`; // 20.12.2026 is a Sunday
    return { ru: weekdayName(iso, "ru"), uz: weekdayName(iso, "uz"), en: weekdayName(iso, "en") };
  }),
  ...[0, 1, 2, 3, 4, 5, 6].map((i) => {
    const iso = `2026-12-${String(20 + i).padStart(2, "0")}`;
    return { ru: weekdayShort(iso, "ru"), uz: weekdayShort(iso, "uz"), en: weekdayShort(iso, "en") };
  }),
];

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The engine writes date bases in the deal's language. When the interface speaks another one, the known words
 * are swapped (numbers and dates stay as they are); anything else is left untouched.
 */
export function localizeBasis(text: string, from: Lang, to: Lang): string {
  if (from === to || !text) return text;
  let out = text;
  for (const tok of BASIS_TOKENS) {
    const re = new RegExp(`(?<![\\p{L}])${escapeRe(tok[from])}(?![\\p{L}])`, "gu");
    out = out.replace(re, tok[to]);
  }
  return out;
}

/** Roadmap kinds whose title is fixed (the engine's own deadlines) — shown in the interface language. */
export const FIXED_TITLE_KINDS: ReadonlySet<RoadmapTask["kind"]> = new Set(["shipment", "presentation", "expiry", "payment", "repatriation"]);
