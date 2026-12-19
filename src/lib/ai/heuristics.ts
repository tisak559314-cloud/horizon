/**
 * Text-layer fallback ("no AI" mode). Pure functions over page texts produced by extractText().
 * - parseLcText: SWIFT MT700 tags (:20: :31C: :31D: :50: :59: :32B: :39A: :41a: :43P: :43T: :44A-F: :45A: :46A: :47A: :48: :71D: …)
 *   plus "Label: value" free-text letters of credit.
 * - parseAmendmentText: MT707.
 * - parseDocumentText: "Label: value" lines + one items table per document.
 * Never guesses: a value that is not in the text stays null; an ambiguous one becomes status "unreadable".
 */
import type {
  BankRole, DocType, ExtractedFact, FieldKey, LcAmendment, LcCondition, LcTerms, PaymentTerms, Qualifier,
  RequiredDocument, SourceRef, TransportMode,
} from "@/lib/types";

import {
  CORE_FIELDS, makeFact, missingFact, readBoolean, readCurrency, readDate, readNumber, readQtyUnit, type FactDraft,
} from "./util";

/* ───────────────────────── lines ───────────────────────── */

export interface Line {
  text: string;
  page: number; // 1-based
}

export function toLines(pages: string[]): Line[] {
  const out: Line[] = [];
  pages.forEach((p, i) => {
    for (const raw of p.split(/\r?\n/)) {
      const text = raw.replace(/\s+$/, "");
      if (text.trim()) out.push({ text, page: i + 1 });
    }
  });
  return out;
}

const SEG_SPLIT = /\s{3,}|\t/;

/* ───────────────────────── document type guess ───────────────────────── */

const TYPE_PATTERNS: Array<{ type: DocType; head: RegExp[]; body: RegExp[]; file: RegExp[] }> = [
  { type: "LC_AMENDMENT", head: [/\bMT\s?707\b/i, /amendment to (a |the )?(documentary )?credit/i, /\bamendment\b/i], body: [/:26E:/, /number of amendment/i, /date of amendment/i], file: [/amd|amend|mt707/i] },
  { type: "LC", head: [/\bMT\s?700\b/i, /letter of credit/i, /issue of a documentary credit/i, /documentary credit\b/i], body: [/:40A:/, /:31D:/, /:46A:/, /:45A:/, /:20:/, /documentary credit number/i], file: [/\blc\b|^lc[-_ ]|mt700|letter.?of.?credit|akkreditiv|аккредитив/i] },
  { type: "INVOICE", head: [/commercial invoice/i, /^\s*invoice\b/i, /\binvoice\b/i, /инвойс|счет-фактура|счёт/i], body: [/total amount/i, /unit price/i], file: [/inv|invoice|инвойс/i] },
  { type: "PACKING_LIST", head: [/packing list/i, /упаковочный лист/i], body: [/pcs per carton|per ctn|net weight/i], file: [/\bpl\b|^pl[-_ ]|packing/i] },
  { type: "CMR", head: [/\bCMR\b/, /consignment note/i, /lettre de voiture/i, /накладная/i], body: [/place of taking over/i, /carrier/i], file: [/cmr/i] },
  { type: "CERT_ORIGIN", head: [/certificate of origin/i, /сертификат происхождения/i, /\bform\s+a\b/i, /ST-?1\b/], body: [/country of origin/i], file: [/^co[-_ ]|cert.*origin|origin/i] },
  { type: "BILL_OF_LADING", head: [/bill of lading/i, /коносамент/i], body: [/port of loading/i, /on board/i], file: [/\bbl\b|b[-_]?l[-_ ]|lading/i] },
  { type: "AIR_WAYBILL", head: [/air ?waybill/i, /\bAWB\b/], body: [/airport of departure/i], file: [/awb|waybill/i] },
  { type: "INSURANCE", head: [/insurance (policy|certificate)/i, /страховой/i], body: [/insured value|sum insured/i], file: [/insur/i] },
  { type: "INSPECTION", head: [/inspection certificate/i, /certificate of inspection/i], body: [/inspected/i], file: [/inspect/i] },
];

export function guessDocType(filename: string, text: string): DocType {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const head = lines.slice(0, 6).join("\n");
  const body = text;
  const base = filename.replace(/\.[a-z0-9]+$/i, "");
  let best: DocType = "OTHER";
  let bestScore = 0;
  for (const t of TYPE_PATTERNS) {
    let score = 0;
    t.head.forEach((re, i) => {
      if (re.test(head)) score += i === 0 ? 6 : 3;
      else if (re.test(body)) score += 1;
    });
    t.body.forEach((re) => {
      if (re.test(body)) score += 1;
    });
    t.file.forEach((re) => {
      if (re.test(base)) score += 2;
    });
    if (t.type === "LC_AMENDMENT" && score > 0 && /\bMT\s?707\b|:26E:/i.test(body)) score += 4;
    if (score > bestScore) {
      best = t.type;
      bestScore = score;
    }
  }
  return bestScore >= 2 ? best : "OTHER";
}

/** Maps an LC 46A item to a document type (earliest keyword wins: "CERTIFICATE OF ORIGIN … INVOICE NUMBER" → CO). */
export function mapRequiredDocType(description: string): DocType {
  const s = description.toUpperCase();
  const keys: Array<[DocType, RegExp]> = [
    ["CERT_ORIGIN", /CERTIFICATE OF ORIGIN|ORIGIN CERTIFICATE|GSP FORM A|FORM A\b|\bST-?1\b/],
    ["PACKING_LIST", /PACKING LIST|PACKING SPECIFICATION|WEIGHT LIST/],
    ["CMR", /\bCMR\b|ROAD (CONSIGNMENT NOTE|TRANSPORT DOCUMENT)|TRUCK (CONSIGNMENT NOTE|WAYBILL)/],
    ["BILL_OF_LADING", /BILLS? OF LADING|\bB\/L\b|OCEAN BILL/],
    ["AIR_WAYBILL", /AIR ?WAYBILL|\bAWB\b|AIR CONSIGNMENT NOTE/],
    ["INSURANCE", /INSURANCE (POLICY|CERTIFICATE)/],
    ["INSPECTION", /INSPECTION CERTIFICATE|CERTIFICATE OF (INSPECTION|QUALITY|QUANTITY)/],
    ["INVOICE", /COMMERCIAL INVOICE|\bINVOICES?\b/],
  ];
  let best: DocType = "OTHER";
  let bestIdx = Infinity;
  for (const [type, re] of keys) {
    const m = re.exec(s);
    if (m && m.index < bestIdx) {
      best = type;
      bestIdx = m.index;
    }
  }
  return best;
}

/* ───────────────────────── LC terms ───────────────────────── */

export function emptyTerms(): LcTerms {
  return {
    lcNumber: null, formOfCredit: null, issueDate: null, applicableRules: null, issuingBank: null, advisingBank: null,
    nominatedBank: null, exporterBankRole: "unknown",
    applicant: { name: null, address: null, country: null }, beneficiary: { name: null, address: null, country: null },
    currency: null, amount: null, amountQualifier: null, amountTolerancePct: null, goodsDescription: null, quantity: null,
    quantityUnit: null, quantityQualifier: null, quantityTolerancePct: null, unitPrice: null, incoterms: null,
    partialShipments: null, transhipment: null, transportMode: null, placeOfReceipt: null, portOfLoading: null,
    portOfDischarge: null, placeOfDelivery: null, latestShipmentDate: null, presentationPeriodDays: null, expiryDate: null,
    expiryPlace: null, paymentTerms: "unknown", deferredDays: null, previouslyDrawnAmount: null, requiredDocuments: [],
    additionalConditions: [], charges: null, sources: {},
  };
}

interface TagBlock {
  tag: string;
  name: string | null;
  lines: Line[]; // value lines
  page: number;
}

const TAG_RE = /^\s*:?(\d{2}[A-Z]?):\s*(.*)$/;

/** Splits SWIFT-style text into tag blocks. Exported for tests. */
export function parseSwiftBlocks(lines: Line[]): TagBlock[] {
  const blocks: TagBlock[] = [];
  let cur: TagBlock | null = null;
  for (const l of lines) {
    const m = TAG_RE.exec(l.text);
    if (m && /^\s*:/.test(l.text)) {
      const rest = m[2].trim();
      const segs = rest.split(SEG_SPLIT).map((s) => s.trim()).filter(Boolean);
      cur = { tag: m[1], name: null, lines: [], page: l.page };
      blocks.push(cur);
      if (segs.length > 1) {
        cur.name = segs[0];
        cur.lines.push({ text: segs.slice(1).join(" "), page: l.page });
      } else if (segs.length === 1) {
        if (looksLikeFieldName(m[1], segs[0])) cur.name = segs[0];
        else cur.lines.push({ text: segs[0], page: l.page });
      }
      continue;
    }
    if (!cur) continue;
    if (/^\s*(-\}|\{5:|END OF MESSAGE)/i.test(l.text) || /FICTIONAL SAMPLE DOCUMENT|Page \d+ of \d+/i.test(l.text)) {
      cur = null;
      continue;
    }
    if (/^SWIFT MESSAGE|^(Sender|Receiver)\s*:|^Continuation of/i.test(l.text.trim())) continue;
    cur.lines.push({ text: l.text.trim(), page: l.page });
  }
  return blocks;
}

const TAG_NAMES: Record<string, RegExp> = {
  "20": /reference|credit number|documentary credit/i,
  "21": /reference/i,
  "23": /reference/i,
  "26E": /number of amendment/i,
  "27": /sequence/i,
  "30": /date of amendment/i,
  "31C": /date of issue/i,
  "31D": /date and place of expiry|expiry/i,
  "31E": /new date of expiry|date of expiry/i,
  "32B": /currency|amount/i,
  "33B": /decrease|amount/i,
  "34B": /new .*amount|amount/i,
  "39A": /tolerance|percentage/i,
  "39B": /maximum/i,
  "40A": /form of/i,
  "40E": /applicable rules/i,
  "41A": /available with/i,
  "41D": /available with/i,
  "42C": /drafts at/i,
  "42P": /deferred|negotiation/i,
  "43P": /partial/i,
  "43T": /transhipment/i,
  "44A": /taking in charge|place of receipt|dispatch/i,
  "44B": /final destination|place of delivery/i,
  "44C": /latest date of shipment/i,
  "44D": /shipment period/i,
  "44E": /port of loading|airport of departure/i,
  "44F": /port of discharge|airport of destination/i,
  "45A": /description of goods/i,
  "46A": /documents required/i,
  "47A": /additional conditions/i,
  "48": /period for presentation/i,
  "49": /confirmation/i,
  "50": /applicant/i,
  "51A": /applicant bank/i,
  "51D": /applicant bank/i,
  "52A": /issuing bank/i,
  "52D": /issuing bank/i,
  "59": /beneficiary/i,
  "71D": /charges/i,
  "72Z": /sender to receiver/i,
  "78": /instructions/i,
  "79Z": /narrative/i,
  "79": /narrative/i,
};

function looksLikeFieldName(tag: string, s: string): boolean {
  const re = TAG_NAMES[tag];
  if (re && re.test(s)) return true;
  // generic: mixed-case words without digits look like a field caption
  return /^[A-Z][a-z]/.test(s) && !/\d/.test(s) && s.length < 80 && !["50", "59", "52D", "41D", "41A"].includes(tag);
}

function blockText(b: TagBlock | undefined): string {
  return b ? b.lines.map((l) => l.text).join("\n").trim() : "";
}
function oneLine(b: TagBlock | undefined): string {
  return b ? b.lines.map((l) => l.text).join(" ").replace(/\s+/g, " ").trim() : "";
}

function swiftDate(s: string): string | null {
  const m = /\b(\d{6})\b/.exec(s);
  if (!m) return null;
  return readDate(m[1], "YMD").iso;
}

function swiftAmount(s: string): { currency: string | null; amount: number | null } {
  const m = /\b([A-Z]{3})\s*([\d.,' ]+\d|\d)/.exec(s.toUpperCase());
  if (!m) return { currency: readCurrency(s), amount: readNumber(s).value };
  let num = m[2].replace(/\s/g, "");
  // SWIFT: comma is the decimal mark ("500000,00"), no thousands separators
  if (/^\d+,\d{0,2}$/.test(num)) num = num.replace(",", ".").replace(/\.$/, "");
  const r = readNumber(num);
  return { currency: m[1], amount: r.ambiguous ? null : r.value };
}

function party(lines: string[]): { name: string | null; address: string | null; country: string | null } {
  const ls = lines.map((l) => l.trim()).filter(Boolean);
  if (!ls.length) return { name: null, address: null, country: null };
  const name = ls[0];
  const address = ls.length > 1 ? ls.slice(1).join(", ") : null;
  const last = ls[ls.length - 1];
  const country = ls.length > 1 && last.includes(",") ? last.split(",").pop()!.trim() || null : null;
  return { name, address, country };
}

function shipmentFlag(s: string): "allowed" | "prohibited" | null {
  const u = s.toUpperCase();
  if (/NOT ALLOWED|PROHIBITED|NOT PERMITTED|FORBIDDEN/.test(u)) return "prohibited";
  if (/ALLOWED|PERMITTED|CONDITIONAL/.test(u)) return "allowed";
  return null;
}

function splitNumbered(text: string): string[] {
  const flat = text.replace(/\s*\n\s*/g, " ").replace(/\s+/g, " ").trim();
  if (!flat) return [];
  const parts = flat.split(/(?:^|\s)(?=(?:\d{1,2}[).]|\+)\s)/).map((s) => s.trim()).filter(Boolean);
  return parts.map((p) => p.replace(/^(?:\d{1,2}[).]|\+)\s*/, "").trim()).filter(Boolean);
}

const WORD_NUM: Record<string, number> = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5, SIX: 6, SEVEN: 7, EIGHT: 8, NINE: 9, TEN: 10, SINGLE: 1, DUPLICATE: 2, TRIPLICATE: 3, QUADRUPLICATE: 4 };
function countWord(s: string): number | null {
  if (/^\d+$/.test(s)) return +s;
  return WORD_NUM[s.toUpperCase()] ?? null;
}

export function parseRequiredDocument(desc: string, index: number, page: number | null): RequiredDocument {
  const u = desc.toUpperCase();
  const docType = mapRequiredDocType(desc);
  let originals: number | null = null;
  let copies: number | null = null;
  let m = /\bIN\s+(\d+|ONE|TWO|THREE|FOUR|FIVE|SIX|DUPLICATE|TRIPLICATE|QUADRUPLICATE)\s*(?:\(\w+\)\s*)?(ORIGINALS?|FOLD|COPIES)?/.exec(u);
  if (m) {
    const n = countWord(m[1]);
    if (m[2] && /COP/.test(m[2])) copies = n;
    else originals = n;
  }
  m = /(\d+|ONE|TWO|THREE|FOUR|FIVE)\s*(?:\(\w+\)\s*)?(NON-NEGOTIABLE\s+)?COPIES/.exec(u);
  if (m) copies = countWord(m[1]);
  m = /(\d+|ONE|TWO|THREE|FOUR|FIVE)\s*(?:\(\w+\)\s*)?ORIGINALS?\b/.exec(u);
  if (m && originals === null) originals = countWord(m[1]);
  if (originals === null && /^(SIGNED\s+)?ORIGINAL\b|\bFULL SET\b/.test(u)) originals = /FULL SET/.test(u) ? null : 1;
  let issuer: string | null = null;
  m = /ISSUED BY\s+(?:THE\s+)?(.+?)(?:,|\s+INDICATING|\s+CERTIFYING|\s+SHOWING|\s+STATING|\s+EVIDENCING|\.\s|\.$|$)/i.exec(desc);
  if (m) issuer = m[1].trim().replace(/\.$/, "");
  const mustReference: RequiredDocument["mustReference"] = [];
  if (docType !== "INVOICE" && /INVOICE\s+(NUMBER|NO\b|NO\.|REF)/.test(u)) mustReference.push("invoice_number");
  if (/(\bLC|L\/C|CREDIT|DC)\s+(NUMBER|NO\b|NO\.|REF)|THIS CREDIT NUMBER/.test(u)) mustReference.push("lc_number");
  if (/CONTRACT\s+(NUMBER|NO\b|NO\.)/.test(u)) mustReference.push("contract_number");
  const mustBeSigned = /\b(SIGNED|MANUALLY SIGNED)\b/.test(u) ? true : null;
  return {
    id: `rd${index + 1}`,
    docType,
    description: desc.trim(),
    originals,
    copies,
    issuer,
    mustReference,
    mustBeSigned,
    page,
    quote: desc.trim().slice(0, 300),
  };
}

function conditionKind(text: string): LcCondition["kind"] {
  const u = text.toUpperCase();
  if (/CHARGE|FEE|COMMISSION/.test(u)) return "charges";
  if (/PRESENT/.test(u)) return "presentation";
  if (/PAYMENT|REIMBURS|PROCEEDS/.test(u)) return "payment";
  if (/SHIPMENT|TRANSPORT|VESSEL|TRUCK|CARRIER|TRANSHIP/.test(u)) return "transport";
  if (/GOODS|PACKING|MARKS|QUANTITY/.test(u)) return "goods";
  if (/DOCUMENT/.test(u)) return "documents";
  return "other";
}

const INCOTERMS_RE = /\b(EXW|FCA|FAS|FOB|CFR|CIF|CPT|CIP|DAP|DPU|DDP|DAT|DDU)\b\s+([A-Z][A-Z .'-]*?[A-Z])(?=\s*(?:\(|,|;|\.|$|\n|INCOTERMS))/i;

export function parseIncoterms(text: string): string | null {
  const m = INCOTERMS_RE.exec(text);
  if (!m) return null;
  return `${m[1].toUpperCase()} ${m[2].trim().toUpperCase()}`.replace(/\s+INCOTERMS.*$/, "");
}

function qualifierOf(word: string | undefined): Qualifier {
  if (!word) return null;
  const u = word.toUpperCase();
  if (/EXACT/.test(u)) return "exact";
  if (/ABOUT|APPROX|CIRCA|CA\.?$/.test(u)) return "about";
  if (/MAX|NOT EXCEEDING|UP TO/.test(u)) return "maximum";
  if (/MIN|AT LEAST|NOT LESS/.test(u)) return "minimum";
  return null;
}

function transportFromDocs(docs: RequiredDocument[], text: string): TransportMode | null {
  const types = new Set(docs.map((d) => d.docType));
  const modes: TransportMode[] = [];
  if (types.has("CMR")) modes.push("road");
  if (types.has("BILL_OF_LADING")) modes.push("sea");
  if (types.has("AIR_WAYBILL")) modes.push("air");
  if (/RAILWAY BILL|RAIL CONSIGNMENT|SMGS|CIM\b/i.test(text)) modes.push("rail");
  if (/MULTIMODAL|COMBINED TRANSPORT/i.test(text)) return "multimodal";
  if (modes.length === 1) return modes[0];
  if (modes.length > 1) return "multimodal";
  return null;
}

function paymentFrom(available: string, drafts: string, deferred: string): { terms: PaymentTerms; days: number | null } {
  const u = `${available} ${drafts} ${deferred}`.toUpperCase();
  let terms: PaymentTerms = "unknown";
  if (/BY MIXED/.test(u)) terms = "mixed";
  else if (/BY DEF(ERRED)?\s*(PAYMENT|PYMT)?/.test(u) && /DEF/.test(available.toUpperCase())) terms = "deferred";
  else if (/BY ACCEPTANCE/.test(u)) terms = "acceptance";
  else if (/BY NEGOTIATION/.test(u)) terms = /SIGHT/.test(drafts.toUpperCase()) ? "negotiation" : "negotiation";
  else if (/BY PAYMENT|AT SIGHT|\bSIGHT\b/.test(u)) terms = "sight";
  const dm = /(\d{1,3})\s*DAYS\s+(AFTER|FROM)/.exec(u);
  return { terms, days: terms === "deferred" || terms === "acceptance" ? (dm ? +dm[1] : null) : null };
}

/** Labeled (non-SWIFT) LC fields — used for free-text letters of credit and to fill gaps. */
const LC_LABELS: Array<[keyof LcTerms | "applicantName" | "beneficiaryName" | "amountRaw" | "expiryRaw", RegExp]> = [
  ["lcNumber", /^(documentary credit|letter of credit|l\/c|lc|credit)\s*(no\.?|number|#)$/i],
  ["issueDate", /^(date of issue|issue date|issued on)$/i],
  ["expiryRaw", /^(date and place of expiry|expiry( date)?|valid until|validity)$/i],
  ["latestShipmentDate", /^(latest (date of )?shipment( date)?|shipment not later than|last shipment date)$/i],
  ["amountRaw", /^(amount|credit amount|currency,? amount)$/i],
  ["applicantName", /^(applicant|buyer|importer)$/i],
  ["beneficiaryName", /^(beneficiary|seller|exporter)$/i],
  ["issuingBank", /^(issuing bank|sender)$/i],
  ["advisingBank", /^(advising bank|receiver)$/i],
  ["applicableRules", /^(applicable rules|subject to)$/i],
  ["formOfCredit", /^(form of (documentary )?credit)$/i],
  ["incoterms", /^(incoterms|delivery terms|terms of delivery)$/i],
];

export function parseLcText(pages: string[]): { terms: LcTerms; warnings: string[]; found: number } {
  const lines = toLines(pages);
  const t = emptyTerms();
  const src: Record<string, SourceRef> = {};
  const set = <K extends keyof LcTerms>(key: K, value: LcTerms[K], quote: string | null, page: number | null) => {
    if (value === null || value === undefined) return;
    t[key] = value;
    src[key as string] = { quote: quote ? quote.slice(0, 300) : null, page, confidence: 0.6 };
  };
  const blocks = parseSwiftBlocks(lines);
  const by = (tag: string) => blocks.find((b) => b.tag === tag);
  const byAny = (...tags: string[]) => tags.map(by).find(Boolean);
  const q = (b: TagBlock | undefined) => (b ? `:${b.tag}: ${oneLine(b)}` : null);

  // header lines: Sender / Receiver / Advising bank
  for (const l of lines.slice(0, 15)) {
    const s = l.text.trim();
    let m = /^Sender\s*:\s*(.+)$/i.exec(s);
    if (m && !t.issuingBank) set("issuingBank", m[1].trim(), s, l.page);
    m = /^(?:Receiver|Advising Bank)\s*:\s*(.+)$/i.exec(s);
    if (m && !t.advisingBank) set("advisingBank", m[1].trim(), s, l.page);
  }

  let b = by("20");
  if (b) set("lcNumber", oneLine(b).split(/\s+/)[0] || null, q(b), b.page);
  b = by("40A");
  if (b) set("formOfCredit", oneLine(b).toUpperCase() || null, q(b), b.page);
  b = by("31C");
  if (b) set("issueDate", swiftDate(oneLine(b)), q(b), b.page);
  b = by("40E");
  if (b) set("applicableRules", oneLine(b) || null, q(b), b.page);
  b = by("31D");
  if (b) {
    const s = oneLine(b);
    set("expiryDate", swiftDate(s), q(b), b.page);
    const place = s.replace(/^\s*\d{6}\s*/, "").trim();
    if (place) set("expiryPlace", place, q(b), b.page);
  }
  b = byAny("52D", "52A");
  if (b) set("issuingBank", oneLine(b) || null, q(b), b.page);
  b = by("50");
  if (b) {
    const p = party(b.lines.map((l) => l.text));
    set("applicant", p, q(b), b.page);
  }
  b = by("59");
  if (b) {
    const p = party(b.lines.map((l) => l.text));
    set("beneficiary", p, q(b), b.page);
  }
  b = by("32B");
  if (b) {
    const a = swiftAmount(oneLine(b));
    set("currency", a.currency, q(b), b.page);
    set("amount", a.amount, q(b), b.page);
  }
  b = by("39A");
  if (b) {
    const m = /(\d{1,2})\s*\/\s*(\d{1,2})/.exec(oneLine(b));
    if (m) set("amountTolerancePct", { plus: +m[1], minus: +m[2] }, q(b), b.page);
  }
  b = by("39B");
  if (b && /NOT EXCEEDING|MAXIMUM/i.test(oneLine(b))) set("amountQualifier", "maximum", q(b), b.page);
  const avail = byAny("41D", "41A");
  const drafts = by("42C");
  const deferred = by("42P");
  if (avail) {
    const bank = avail.lines[0]?.text.replace(/\bBY\s+.*$/i, "").trim().replace(/,$/, "") || null;
    if (bank && !/^ANY BANK/i.test(bank)) set("nominatedBank", bank, q(avail), avail.page);
  }
  if (avail || drafts) {
    const p = paymentFrom(oneLine(avail), oneLine(drafts), oneLine(deferred));
    set("paymentTerms", p.terms, q(avail ?? drafts), (avail ?? drafts)!.page);
    if (p.days !== null) set("deferredDays", p.days, q(deferred ?? avail), (deferred ?? avail)!.page);
  }
  b = by("43P");
  if (b) set("partialShipments", shipmentFlag(oneLine(b)), q(b), b.page);
  b = by("43T");
  if (b) set("transhipment", shipmentFlag(oneLine(b)), q(b), b.page);
  b = by("44A");
  if (b) set("placeOfReceipt", oneLine(b) || null, q(b), b.page);
  b = by("44E");
  if (b) set("portOfLoading", oneLine(b) || null, q(b), b.page);
  b = by("44F");
  if (b) set("portOfDischarge", oneLine(b) || null, q(b), b.page);
  b = by("44B");
  if (b) set("placeOfDelivery", oneLine(b) || null, q(b), b.page);
  b = by("44C");
  if (b) set("latestShipmentDate", swiftDate(oneLine(b)), q(b), b.page);

  const goods = by("45A");
  if (goods) {
    const gl = goods.lines.map((l) => l.text.replace(/^\+\s*/, "").trim()).filter(Boolean);
    const first = gl.find((l) => !/^(QUANTITY|UNIT PRICE|PRICE|DELIVERY TERMS|TERMS|INCOTERMS|COUNTRY OF ORIGIN|ORIGIN|PACKING|AMOUNT|TOTAL)\b/i.test(l));
    if (first) set("goodsDescription", first, `:45A: ${first}`, goods.page);
    const all = gl.join("\n");
    const qm = /(EXACTLY|ABOUT|APPROXIMATELY|CIRCA|MAXIMUM|NOT EXCEEDING|UP TO|MINIMUM|AT LEAST)?\s*(\d[\d\s.,]*\d|\d)\s*(PCS|PIECES|PC|UNITS|KGS?|MT|CTNS?|CARTONS|SETS|PAIRS|DOZENS?)\b/i.exec(all);
    if (qm) {
      const n = readNumber(qm[2]);
      if (!n.ambiguous && n.value !== null) {
        set("quantity", n.value, qm[0].trim(), goods.page);
        const unit = qm[3].toUpperCase();
        set("quantityUnit", /^(PIECES|PC|UNITS)$/.test(unit) ? "PCS" : unit.replace(/^CARTONS$/, "CTN"), qm[0].trim(), goods.page);
        set("quantityQualifier", qualifierOf(qm[1]), qm[0].trim(), goods.page);
      }
      const tol = /(?:\+\/-|PLUS\/MINUS|MORE OR LESS)\s*(\d{1,2})\s*(?:%|PCT|PERCENT)/i.exec(all);
      if (tol) set("quantityTolerancePct", { plus: +tol[1], minus: +tol[1] }, tol[0], goods.page);
    }
    const pm = /(?:UNIT PRICE|PRICE)\s*:?\s*([A-Z]{3})?\s*(\d[\d\s.,]*)\s*(?:PER|\/)\s*(?:PC|PCS|PIECE|UNIT|SET|PAIR|KG)/i.exec(all) ??
      /\b([A-Z]{3})\s*(\d[\d.,]*)\s*(?:PER|\/)\s*(?:PC|PCS|PIECE|UNIT)\b/i.exec(all);
    if (pm) {
      const n = readNumber(pm[2]);
      if (!n.ambiguous && n.value !== null) set("unitPrice", n.value, pm[0].trim(), goods.page);
    }
    const inc = parseIncoterms(all);
    if (inc) set("incoterms", inc, gl.find((l) => l.toUpperCase().includes(inc.split(" ")[0])) ?? inc, goods.page);
  }

  const docs = by("46A");
  if (docs) {
    const items = splitNumbered(blockText(docs));
    t.requiredDocuments = items.map((d, i) => parseRequiredDocument(d, i, docs.page));
    src.requiredDocuments = { quote: `:46A: ${items[0] ?? ""}`.slice(0, 300), page: docs.page, confidence: 0.6 };
  }
  const cond = by("47A");
  if (cond) {
    t.additionalConditions = splitNumbered(blockText(cond)).map((text, i) => ({ id: `ac${i + 1}`, text, kind: conditionKind(text), page: cond.page }));
    src.additionalConditions = { quote: `:47A: ${t.additionalConditions[0]?.text ?? ""}`.slice(0, 300), page: cond.page, confidence: 0.6 };
  }
  b = by("71D");
  if (b) set("charges", oneLine(b) || null, q(b), b.page);
  b = by("48");
  if (b) {
    const m = /^(\d{1,3})\b/.exec(oneLine(b)) ?? /WITHIN\s+(\d{1,3})\s+(?:CALENDAR\s+)?DAYS/i.exec(oneLine(b));
    if (m) set("presentationPeriodDays", +m[1], q(b), b.page);
  }

  // ── free-text LCs: "Label: value" lines fill remaining gaps ──
  const labeled = labeledPairs(lines);
  for (const p of labeled) {
    for (const [key, re] of LC_LABELS) {
      if (!re.test(p.label)) continue;
      const v = p.value;
      if (!v) continue;
      switch (key) {
        case "lcNumber": if (!t.lcNumber) set("lcNumber", v.split(/\s+/)[0], p.quote, p.page); break;
        case "issueDate": if (!t.issueDate) set("issueDate", readDate(v).iso, p.quote, p.page); break;
        case "latestShipmentDate": if (!t.latestShipmentDate) set("latestShipmentDate", readDate(v).iso, p.quote, p.page); break;
        case "expiryRaw":
          if (!t.expiryDate) {
            set("expiryDate", readDate(v).iso, p.quote, p.page);
            const place = /\b(?:IN|AT)\s+([A-Z][A-Za-z ,]+)$/i.exec(v);
            if (place && !t.expiryPlace) set("expiryPlace", place[1].trim(), p.quote, p.page);
          }
          break;
        case "amountRaw":
          if (t.amount === null) {
            const a = swiftAmount(v);
            set("currency", a.currency, p.quote, p.page);
            set("amount", a.amount, p.quote, p.page);
          }
          break;
        case "applicantName": if (!t.applicant.name) set("applicant", { name: v, address: p.next ?? null, country: null }, p.quote, p.page); break;
        case "beneficiaryName": if (!t.beneficiary.name) set("beneficiary", { name: v, address: p.next ?? null, country: null }, p.quote, p.page); break;
        case "issuingBank": if (!t.issuingBank) set("issuingBank", v, p.quote, p.page); break;
        case "advisingBank": if (!t.advisingBank) set("advisingBank", v, p.quote, p.page); break;
        case "applicableRules": if (!t.applicableRules) set("applicableRules", v, p.quote, p.page); break;
        case "formOfCredit": if (!t.formOfCredit) set("formOfCredit", v.toUpperCase(), p.quote, p.page); break;
        case "incoterms": if (!t.incoterms) set("incoterms", parseIncoterms(v) ?? v, p.quote, p.page); break;
      }
    }
  }
  const fullText = pages.join("\n");
  if (!t.incoterms) {
    const inc = parseIncoterms(fullText);
    if (inc) set("incoterms", inc, inc, null);
  }

  const role: BankRole = t.nominatedBank && t.advisingBank && sameBank(t.nominatedBank, t.advisingBank)
    ? /CONFIRM\b/i.test(oneLine(by("49"))) && !/WITHOUT/i.test(oneLine(by("49"))) ? "confirming" : "nominated"
    : t.advisingBank ? "advising" : "unknown";
  t.exporterBankRole = role;
  if (role !== "unknown") src.exporterBankRole = { quote: q(by("41D") ?? by("41A")) ?? (t.advisingBank ? `Advising bank: ${t.advisingBank}` : null), page: (by("41D") ?? by("41A"))?.page ?? null, confidence: 0.5 };
  t.transportMode = transportFromDocs(t.requiredDocuments, fullText);
  if (t.transportMode) src.transportMode = { quote: src.requiredDocuments?.quote ?? null, page: src.requiredDocuments?.page ?? null, confidence: 0.5 };
  t.sources = src;

  const found = Object.keys(src).length;
  const warnings: string[] = [];
  return { terms: t, warnings, found };
}

function sameBank(a: string, b: string): boolean {
  const k = (s: string) => s.toUpperCase().replace(/[^A-Z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length > 2).slice(0, 2).join(" ");
  return k(a) === k(b);
}

/* ───────────────────────── amendment ───────────────────────── */

export function parseAmendmentText(pages: string[]): {
  number: number | null; date: string | null; text: string; changes: LcAmendment["changes"]; lcNumber: string | null;
} {
  const lines = toLines(pages);
  const blocks = parseSwiftBlocks(lines);
  const by = (tag: string) => blocks.find((b) => b.tag === tag);
  const changes: LcAmendment["changes"] = {};
  let number: number | null = null;
  let date: string | null = null;
  const n = by("26E");
  if (n) number = readNumber(oneLine(n)).value;
  const d = by("30");
  if (d) date = swiftDate(oneLine(d));
  let b = by("44C");
  if (b) {
    const v = swiftDate(oneLine(b));
    if (v) changes.latestShipmentDate = v;
  }
  b = by("31E");
  if (b) {
    const v = swiftDate(oneLine(b));
    if (v) changes.expiryDate = v;
  }
  b = by("34B");
  if (b) {
    const a = swiftAmount(oneLine(b));
    if (a.amount !== null) changes.amount = a.amount;
  }
  b = by("48");
  if (b) {
    const m = /^(\d{1,3})\b/.exec(oneLine(b));
    if (m) changes.presentationPeriodDays = +m[1];
  }
  for (const [tag, key] of [["44A", "placeOfReceipt"], ["44B", "placeOfDelivery"], ["44E", "portOfLoading"], ["44F", "portOfDischarge"]] as const) {
    b = by(tag);
    if (b && oneLine(b)) changes[key] = oneLine(b);
  }
  b = by("43P");
  if (b && shipmentFlag(oneLine(b))) changes.partialShipments = shipmentFlag(oneLine(b));
  b = by("43T");
  if (b && shipmentFlag(oneLine(b))) changes.transhipment = shipmentFlag(oneLine(b));
  const narrative = blockText(by("79Z") ?? by("79"));
  // free-text amendments: "Amendment No. 1", "latest date of shipment ... extended to 25 November 2026"
  const full = pages.join("\n");
  if (number === null) {
    const m = /AMENDMENT\s*(?:NO\.?|NUMBER|#)\s*(\d+)/i.exec(full);
    if (m) number = +m[1];
  }
  if (date === null) {
    const m = /DATE OF AMENDMENT\s*:?\s*(.+)/i.exec(full);
    if (m) date = readDate(m[1]).iso;
  }
  if (!changes.latestShipmentDate) {
    const m = /LATEST (?:DATE OF )?SHIPMENT[^\n.]*?(?:EXTENDED|AMENDED|CHANGED)\s+TO\s+([^\n.]+)/i.exec(full);
    if (m) {
      const v = readDate(m[1]).iso;
      if (v) changes.latestShipmentDate = v;
    }
  }
  if (!changes.expiryDate) {
    const m = /(?:EXPIRY|VALIDITY)[^\n.]*?(?:EXTENDED|AMENDED|CHANGED)\s+TO\s+([^\n.]+)/i.exec(full);
    if (m) {
      const v = readDate(m[1]).iso;
      if (v) changes.expiryDate = v;
    }
  }
  const lcNumber = oneLine(by("20")).split(/\s+/)[0] || oneLine(by("23")).split(/\s+/)[0] || null;
  const text = (narrative || full).replace(/\s+\n/g, "\n").trim().slice(0, 4000);
  return { number, date, text, changes, lcNumber };
}

/* ───────────────────────── shipping documents ───────────────────────── */

interface Pair {
  label: string;
  value: string;
  page: number;
  quote: string;
  /** next line (continuation, e.g. address under a name) */
  next: string | null;
}

/** Extracts "Label: value" pairs from reconstructed lines (several pairs per line are supported). */
export function labeledPairs(lines: Line[]): Pair[] {
  const out: Pair[] = [];
  lines.forEach((l, idx) => {
    const segs = l.text.split(SEG_SPLIT).map((s) => s.trim()).filter(Boolean);
    for (let i = 0; i < segs.length; i++) {
      const m = /^([^:]{2,80}?):\s*(.*)$/.exec(segs[i]);
      if (!m) continue;
      let value = m[2].trim();
      let consumed = 0;
      if (!value && i + 1 < segs.length && !/^[^:]{2,80}:\s*/.test(segs[i + 1])) {
        value = segs[i + 1];
        consumed = 1;
      }
      const nextLine = lines[idx + 1];
      let next: string | null = null;
      if (nextLine && nextLine.page === l.page && !/:/.test(nextLine.text) && nextLine.text.split(SEG_SPLIT).length === 1) next = nextLine.text.trim();
      out.push({ label: m[1].trim(), value, page: l.page, quote: `${m[1].trim()}: ${value}`, next });
      i += consumed;
    }
  });
  return out;
}

type LabelRule = { field: FieldKey; re: RegExp; types?: DocType[]; not?: DocType[]; withAddress?: FieldKey; transform?: (v: string) => string | null };

const REF_TOKEN = /\b([A-Z]{1,6}[-/ ]?[A-Z0-9]*\d[A-Z0-9\-/.]*)\b/i;
function refToken(v: string): string | null {
  const s = v.replace(/^(NO\.?|NUMBER|#)\s*/i, "");
  const m = REF_TOKEN.exec(s);
  return m ? m[1].replace(/[.,]$/, "") : s.split(/\s+/)[0] || null;
}
function invoiceRefFrom(v: string): string | null {
  const m = /(?:INVOICE|INV\.)\s+(?:NO\.?\s*|NUMBER\s*|#\s*)?([A-Z0-9][A-Z0-9\-/]*\d[A-Z0-9\-/]*)/i.exec(v);
  if (m) return m[1];
  return refToken(v);
}

const LABEL_RULES: LabelRule[] = [
  // numbers / dates
  { field: "doc_number", re: /^(commercial\s+)?invoice\s*(no\.?|number|#)$/i, types: ["INVOICE"] },
  { field: "doc_number", re: /^packing\s+list\s*(no\.?|number|#)$/i, types: ["PACKING_LIST"] },
  { field: "doc_number", re: /^(cmr\s*)(no\.?|number|#)?$/i, types: ["CMR"] },
  { field: "doc_number", re: /^certificate\s*(no\.?|number|#)$/i, types: ["CERT_ORIGIN", "INSPECTION", "INSURANCE"] },
  { field: "doc_number", re: /^(b\/l|bill of lading|awb|policy|document)\s*(no\.?|number|#)$/i },
  { field: "doc_date", re: /^((invoice|packing list|document)\s+)?date$/i, not: ["CMR"] },
  { field: "doc_date", re: /^date of issue$|^issue date$|^place and date of issue$/i },
  { field: "doc_date", re: /^\d*\.?\s*established in .* on$|^established on$|^date of cmr$/i, types: ["CMR"] },
  { field: "lc_number_ref", re: /^(l\/c|lc|documentary credit|letter of credit|credit)\s*(no\.?|number|ref\.?|reference)?$/i, transform: refToken },
  { field: "invoice_number_ref", re: /^(\d+\.\s*)?(commercial\s+)?invoice\s*(no\.?|number|ref\.?)(\s+and date)?$/i, not: ["INVOICE"], transform: invoiceRefFrom },
  { field: "invoice_number_ref", re: /^(\d+\.\s*)?documents attached$/i, types: ["CMR"], transform: (v) => (/INV/i.test(v) ? invoiceRefFrom(v) : null) },
  // parties
  { field: "seller_name", re: /^(\d+\.\s*)?(seller|exporter|shipper|sender|beneficiary)\b(?!.*(signature|stamp|instruction|reference|declaration))(?!')/i, withAddress: "seller_address" },
  { field: "buyer_name", re: /^(\d+\.\s*)?(buyer|applicant|importer)\b(?!.*(signature|stamp|reference))/i, withAddress: "buyer_address" },
  { field: "consignee_name", re: /^(\d+\.\s*)?consignee\b/i },
  { field: "consignee_name", re: /^buyer\s*\(consignee\)$/i },
  { field: "notify_party", re: /^(\d+\.\s*)?notify( party)?\b/i },
  { field: "issuer_name", re: /^issued by$|^issuing authority$|^certifying authority$/i },
  // goods & money
  { field: "goods_description", re: /^(\d+\.\s*)?(description of goods|nature of the goods|goods description|goods|commodity)$/i },
  { field: "currency", re: /^currency$/i },
  { field: "unit_price", re: /^unit price$/i },
  { field: "total_quantity", re: /^total (quantity|pieces|pcs)$/i },
  { field: "total_amount", re: /^(total amount|total value|total invoice value|amount due|invoice total)$/i },
  { field: "discount_amount", re: /^discount$/i },
  { field: "charges_amount", re: /^(freight|charges|other charges)$/i },
  { field: "incoterms", re: /^(terms of delivery|delivery terms|incoterms?)$/i },
  { field: "origin_country", re: /^(\d+\.\s*)?(country of origin|origin of goods|origin)$/i },
  // packing & weights
  { field: "total_packages", re: /^(\d+\.\s*)?(total packages|number of packages|total cartons|no\. of packages|packages)$/i },
  { field: "net_weight", re: /^(total )?net weight(,? kg)?$/i },
  { field: "gross_weight", re: /^(\d+\.\s*)?(total )?gross weight(,? ?kg)?$/i },
  // transport
  { field: "place_of_receipt", re: /^(\d+\.\s*)?(place (and date )?of taking over( the goods)?|place of receipt)$/i },
  { field: "place_of_dispatch", re: /^(\d+\.\s*)?(place of dispatch|port of loading|airport of departure)$/i },
  { field: "place_of_delivery", re: /^(\d+\.\s*)?(place of delivery( of the goods)?|final destination|destination|port of discharge)$/i },
  { field: "shipment_date", re: /^(\d+\.\s*)?(date of taking over|shipment date|date of shipment|on board date|shipped on board)$/i },
  { field: "carrier_name", re: /^(\d+\.\s*)?carrier\b(?!.*(stamp|signature))/i },
  { field: "vehicle_number", re: /^(vehicle( registration)?( no\.?| number)?|truck( no\.?| number)?|registration no\.?)$/i },
  // authentication
  { field: "carrier_mark_present", re: /^(carrier (signature|stamp|mark)|signature and stamp of the carrier)$/i },
  { field: "signed", re: /^((sender|exporter|seller|shipper)\s+)?signature$|^signed$/i },
  { field: "stamp_present", re: /^(company|official|sender|exporter)?\s*stamp$/i },
  { field: "corrections_present", re: /^corrections?$/i },
];

interface TableRow {
  itemKey: string;
  cells: Record<string, { raw: string; header: string }>;
  page: number;
  quote: string;
}

function columnField(header: string): FieldKey | "itemNo" | null {
  const h = header.toLowerCase();
  if (/^(no\.?|#|item|pos\.?)$/.test(h)) return "itemNo";
  if (/description|goods|commodity/.test(h)) return "item.description";
  if (/pcs per|per carton|per ctn|pcs\s*\/\s*ctn|qty per/.test(h)) return "item.pcs_per_carton";
  if (/cartons?|ctns?|packages|pkgs/.test(h)) return "item.cartons";
  if (/^unit$|^uom$/.test(h)) return "item.unit";
  if (/unit price|price/.test(h)) return "item.unit_price";
  if (/amount|value|total/.test(h)) return "item.amount";
  if (/quantity|qty|pieces/.test(h)) return "item.quantity";
  if (/net/.test(h)) return "item.net_weight";
  if (/gross/.test(h)) return "item.gross_weight";
  return null;
}

/** Finds one items table: a header line with ≥3 recognized columns, then rows starting with an item number. */
export function parseItemsTable(lines: Line[]): TableRow[] {
  const rows: TableRow[] = [];
  for (let i = 0; i < lines.length; i++) {
    const segs = lines[i].text.split(SEG_SPLIT).map((s) => s.trim()).filter(Boolean);
    if (segs.length < 3) continue;
    const fields = segs.map(columnField);
    if (fields.filter(Boolean).length < 3 || !fields.includes("item.description")) continue;
    for (let j = i + 1; j < lines.length; j++) {
      const cells = lines[j].text.split(SEG_SPLIT).map((s) => s.trim()).filter(Boolean);
      if (cells.length !== segs.length || !/^\d{1,3}$/.test(cells[0])) break;
      const row: TableRow = { itemKey: cells[0], cells: {}, page: lines[j].page, quote: lines[j].text.replace(/\s{2,}/g, " | ") };
      cells.forEach((c, k) => {
        const f = fields[k];
        if (f && f !== "itemNo") row.cells[f] = { raw: c, header: segs[k] };
      });
      if (fields[0] !== "itemNo") row.itemKey = String(rows.length + 1);
      rows.push(row);
    }
    if (rows.length) break;
  }
  return rows;
}

function headerUnit(header: string): string | null {
  const m = /\((kg|kgs|t|mt|lbs?)\)|,\s*(kg|kgs)\b/i.exec(header);
  return m ? (m[1] ?? m[2]).toLowerCase() : null;
}
function headerCurrency(header: string): string | null {
  const m = /\(([A-Z]{3})\)/.exec(header);
  return m ? m[1] : null;
}

export function parseDocumentText(docType: DocType, pages: string[]): { facts: ExtractedFact[]; label: string | null; issuer: string | null } {
  const lines = toLines(pages);
  const pairs = labeledPairs(lines);
  const drafts = new Map<FieldKey, FactDraft>();
  let docCurrency: string | null = null;
  const put = (d: FactDraft) => {
    const prev = drafts.get(d.field);
    if (!prev) drafts.set(d.field, d);
    else if (d.value === true && prev.value !== true && readBoolean(prev.rawText) !== true) drafts.set(d.field, d);
  };

  for (const p of pairs) {
    for (const rule of LABEL_RULES) {
      if (rule.types && !rule.types.includes(docType)) continue;
      if (rule.not && rule.not.includes(docType)) continue;
      if (!rule.re.test(p.label)) continue;
      const v = rule.transform ? rule.transform(p.value) : p.value;
      if (!v) continue;
      if (rule.field === "carrier_mark_present" || rule.field === "signed" || rule.field === "stamp_present" || rule.field === "corrections_present") {
        put({ field: rule.field, rawText: p.value, value: readBoolean(p.value), page: p.page, quote: p.quote, confidence: 0.7 });
        if (rule.field === "carrier_mark_present" && /STAMP/i.test(p.label) && readBoolean(p.value)) {
          put({ field: "stamp_present", rawText: p.value, value: true, page: p.page, quote: p.quote, confidence: 0.6 });
        }
      } else if (rule.field === "currency") {
        docCurrency = readCurrency(v);
        put({ field: "currency", rawText: v, value: docCurrency, page: p.page, quote: p.quote, confidence: 0.7 });
      } else if (rule.field === "incoterms") {
        put({ field: "incoterms", rawText: v, value: parseIncoterms(v) ?? v, page: p.page, quote: p.quote, confidence: 0.7 });
      } else {
        put({ field: rule.field, rawText: v, page: p.page, quote: p.quote, confidence: 0.7 });
      }
      if (rule.withAddress && p.next && !drafts.has(rule.withAddress)) {
        put({ field: rule.withAddress, rawText: p.next, page: p.page, quote: `${p.quote} / ${p.next}`, confidence: 0.6 });
      }
      // CMR sender / CO exporter address; consignee address is not a FieldKey
      break;
    }
  }

  // derived units from quantities
  const tq = drafts.get("total_quantity");
  if (tq && !drafts.has("quantity_unit")) {
    const u = readQtyUnit(tq.rawText);
    if (u) put({ field: "quantity_unit", rawText: tq.rawText, value: u, page: tq.page, quote: tq.quote, confidence: 0.6 });
  }
  const tp = drafts.get("total_packages");
  if (tp && !drafts.has("package_unit")) {
    const u = readQtyUnit(tp.rawText) ?? packingMethodUnit(pairs);
    if (u) {
      put({ field: "package_unit", rawText: tp.rawText, value: u, page: tp.page, quote: tp.quote, confidence: 0.6 });
      if (!readQtyUnit(tp.rawText)) tp.unit = u;
    }
  }
  if (!docCurrency) {
    const ta = drafts.get("total_amount");
    docCurrency = readCurrency(ta?.rawText);
    if (docCurrency && docType === "INVOICE" && !drafts.has("currency")) put({ field: "currency", rawText: ta!.rawText, value: docCurrency, page: ta!.page, quote: ta!.quote, confidence: 0.6 });
  }

  const facts: ExtractedFact[] = [];
  for (const d of drafts.values()) facts.push(makeFact({ ...d, currency: docCurrency }, "text"));

  // items table
  const rows = parseItemsTable(lines);
  for (const r of rows) {
    for (const [f, cell] of Object.entries(r.cells) as Array<[FieldKey, { raw: string; header: string }]>) {
      const fact = makeFact(
        { field: f, itemKey: r.itemKey, rawText: cell.raw, page: r.page, quote: r.quote, confidence: 0.7, weightUnit: headerUnit(cell.header), currency: headerCurrency(cell.header) ?? docCurrency },
        "text",
      );
      if (f === "item.pcs_per_carton") fact.unit = "PCS/CTN";
      if (f === "item.cartons" && !fact.unit) fact.unit = "CTN";
      if (f === "item.quantity" && !fact.unit) fact.unit = (r.cells["item.unit"]?.raw ?? "").toUpperCase() || readQtyUnit(drafts.get("total_quantity")?.rawText) || null;
      facts.push(fact);
    }
  }

  // goods description printed only inside a single-row items table (typical invoice layout)
  if (!facts.some((f) => f.field === "goods_description")) {
    const descs = facts.filter((f) => f.field === "item.description" && f.value);
    if (descs.length === 1) facts.push({ ...descs[0], field: "goods_description", itemKey: null, confidence: 0.6 });
  }

  // explicit "missing" marks for core fields
  for (const f of CORE_FIELDS[docType] ?? []) {
    if (!facts.some((x) => x.field === f)) facts.push(missingFact(f, "text"));
  }

  const label = (facts.find((f) => f.field === "doc_number" && f.value)?.value as string | undefined) ?? null;
  const issuerField: FieldKey = docType === "CERT_ORIGIN" || docType === "INSPECTION" || docType === "INSURANCE" ? "issuer_name" : docType === "CMR" ? "carrier_name" : "seller_name";
  const issuer = (facts.find((f) => f.field === issuerField && f.value)?.value as string | undefined) ?? null;
  return { facts, label, issuer };
}

function packingMethodUnit(pairs: Pair[]): string | null {
  const p = pairs.find((x) => /method of packing|kind of packages|packing/i.test(x.label));
  return p ? readQtyUnit(p.value) : null;
}
