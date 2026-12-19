/**
 * Pure helpers for the TOOLS area (builder, chat, calculator, costs). No React, no IO — unit-tested in tools.test.ts.
 */
import Decimal from "decimal.js";
import type { Lang } from "@/lib/types";

const LOCALE: Record<Lang, string> = { ru: "ru-RU", uz: "uz-Latn-UZ", en: "en-US" };

/**
 * Group digits: "100 000" (ru/uz) / "100,000" (en). `digits` = fixed fraction digits; default: 0 for integers, else 2.
 * The group separator is a no-break space, so "99 000" never splits across two lines.
 */
export function num(n: number | null | undefined, lang: Lang = "ru", digits?: number): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  const d = digits ?? (Number.isInteger(n) ? 0 : 2);
  // uz-Latn grouping is not available in every ICU build — fall back to ru-style spaces.
  const locale = lang === "uz" ? LOCALE.ru : LOCALE[lang];
  return new Intl.NumberFormat(locale, { minimumFractionDigits: d, maximumFractionDigits: d }).format(n).replace(/ | /g, " ");
}

/**
 * Money with the currency code after the amount — one style across the app ("500 000 USD", "3 452,05 USD",
 * "1 320 000 UZS"). `sign` adds "+ " / "− " for flows. Fractions only when the amount has cents (or `digits` is given).
 */
export function money(n: number | null | undefined, currency: string | null | undefined, lang: Lang = "ru", opts: { sign?: boolean; digits?: number } = {}): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  const abs = Math.abs(n);
  const body = num(abs, lang, opts.digits);
  const cur = (currency ?? "").toUpperCase();
  const core = cur ? `${body}\u00a0${cur}` : body;
  if (n < 0) return `−\u00a0${core}`;
  if (opts.sign && n > 0) return `+\u00a0${core}`;
  return core;
}

/**
 * Engine formulas write dollars as "$350 000" / "−$40 000" — re-render them in the app style ("350 000 USD").
 * Display only: digits are kept as they are.
 */
export function codeAfter(s: string): string {
  return s.replace(/(−|-)?\$\s?(\d(?:[\d\u00a0\u202f ,.]*\d)?)/g, (_m, sign: string | undefined, body: string) => `${sign ? "−" : ""}${body}\u00a0USD`);
}

/** Russian-style plural: plural(3, ["оригинал", "оригинала", "оригиналов"]) → "оригинала". */
export function pluralRu(n: number, forms: [string, string, string]): string {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return forms[2];
  if (b === 1) return forms[0];
  if (b >= 2 && b <= 4) return forms[1];
  return forms[2];
}

/** Server notes use "оригинал(а)" / "original(s)" — pick the right word form for the number in front of it. */
export function tidyNote(s: string): string {
  return s
    .replace(/(\d+) оригинал\(а\)/g, (_m, n: string) => `${n} ${pluralRu(Number(n), ["оригинал", "оригинала", "оригиналов"])}`)
    .replace(/(\d+) original\(s\)/g, (_m, n: string) => `${n} ${Number(n) === 1 ? "original" : "originals"}`);
}

/**
 * Parse a number typed by a person: "350 000", "350000", "3 452,05", "3,452.05", "12.5", "12,5".
 * Returns null for empty / invalid input (never guesses). Negative numbers are rejected (null).
 */
export function parseNum(raw: string | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  let s = String(raw).trim().replace(/[\s  ']/g, "");
  if (!s) return null;
  const hasDot = s.includes(".");
  const hasComma = s.includes(",");
  if (hasDot && hasComma) {
    // the last separator is the decimal one
    if (s.lastIndexOf(",") > s.lastIndexOf(".")) s = s.replace(/\./g, "").replace(",", ".");
    else s = s.replace(/,/g, "");
  } else if (hasComma) {
    const parts = s.split(",");
    if (parts.length === 2 && parts[1].length > 0 && parts[1].length <= 2) s = `${parts[0]}.${parts[1]}`;
    else if (parts.slice(1).every((p) => p.length === 3)) s = parts.join("");
    else return null;
  }
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const v = Number(s);
  return Number.isFinite(v) ? v : null;
}

/** Integer parse (days, cartons): "1 000" → 1000; decimals → null. */
export function parseInt0(raw: string | null | undefined): number | null {
  const v = parseNum(raw);
  return v !== null && Number.isInteger(v) ? v : null;
}

/** "2026-11-20" → "20.11.2026" (pure string math, no timezone shifts). */
export function fmtIsoDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : iso;
}

/** "2026-11-20" → "20.11.2026" for a date field. */
export const isoToDmy = (iso: string): string => fmtIsoDate(iso);

/** Typed text → "dd.mm.yyyy" as far as it goes: digits only, dots inserted ("201120" → "20.11.20"). */
export function maskDmy(raw: string): string {
  const d = raw.replace(/\D/g, "").slice(0, 8);
  if (d.length <= 2) return d;
  if (d.length <= 4) return `${d.slice(0, 2)}.${d.slice(2)}`;
  return `${d.slice(0, 2)}.${d.slice(2, 4)}.${d.slice(4)}`;
}

/** "20.11.2026" → "2026-11-20" when it is a real calendar date, else null. */
export function dmyToIso(s: string): string | null {
  const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(s.trim());
  if (!m) return null;
  const [dd, mm, yyyy] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mm < 1 || mm > 12 || dd < 1 || yyyy < 1900 || yyyy > 2200) return null;
  const last = new Date(Date.UTC(yyyy, mm, 0)).getUTCDate();
  if (dd > last) return null;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

/**
 * A number for a form field, in the same style a person types it: "100 000", "4 800,5" (ru/uz), "4,800.5" (en).
 * Decimals are kept as they are (never padded or rounded). More than two decimals stay with a dot ("0.125"): parseNum
 * reads a comma followed by three digits as a thousands separator. Round-trips with parseNum.
 */
export function formNum(n: number | null | undefined, lang: Lang = "ru"): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "";
  const [i, f = ""] = String(Math.abs(n)).split(".");
  if (/e/i.test(i)) return String(n);
  const sep = lang === "en" ? "," : " ";
  const grouped = i.replace(/\B(?=(\d{3})+(?!\d))/g, sep);
  const dec = !f ? "" : lang === "en" || f.length > 2 ? `.${f}` : `,${f}`;
  return `${n < 0 ? "-" : ""}${grouped}${dec}`;
}

/** Shipping documents of a deal: current versions, without the LC and its amendments (the LC is the basis, not a document to present). */
export function shippingDocs<T extends { superseded: boolean; docType: string }>(docs: T[]): T[] {
  return docs.filter((d) => !d.superseded && d.docType !== "LC" && d.docType !== "LC_AMENDMENT");
}

/** One count for «документов: N» everywhere (deal tabs, chat, /deals card): distinct shipping documents. */
export function shippingDocCount(docs: Array<{ superseded: boolean; docType: string; documentKey: string }>): number {
  return new Set(shippingDocs(docs).map((d) => d.documentKey)).size;
}

/** a × b with decimal.js, rounded to `dp` (default 2). */
export function mul(a: number, b: number, dp = 2): number {
  return new Decimal(a).times(b).toDecimalPlaces(dp, Decimal.ROUND_HALF_UP).toNumber();
}

/** Sum with decimal.js. */
export function sum(xs: number[]): number {
  return xs.reduce((s, x) => s.plus(x), new Decimal(0)).toNumber();
}

/* ───────────── Packing rows (builder) ───────────── */

export interface PackageRowInput {
  description: string;
  cartons: string;
  pcsPerCarton: string;
  netWeightKg: string;
  grossWeightKg: string;
}

export const emptyPackageRow = (): PackageRowInput => ({ description: "", cartons: "", pcsPerCarton: "", netWeightKg: "", grossWeightKg: "" });

export interface PackagesTotals {
  /** Rows with both cartons and pcs filled. */
  complete: number;
  /** Rows where only some of cartons/pcs are filled (or invalid). */
  incomplete: number;
  cartons: number;
  quantity: number;
  /** Sum of row weights — only when every complete row has that weight. */
  net: number | null;
  gross: number | null;
}

/** Live totals of the packing editor. Never rounds or "fixes" values: 1 000 × 99 = 99 000. */
export function packagesTotals(rows: PackageRowInput[]): PackagesTotals {
  let complete = 0;
  let incomplete = 0;
  const cartons: number[] = [];
  const qty: number[] = [];
  const net: Array<number | null> = [];
  const gross: Array<number | null> = [];
  for (const r of rows) {
    const c = parseNum(r.cartons);
    const p = parseNum(r.pcsPerCarton);
    const blank = !r.cartons.trim() && !r.pcsPerCarton.trim();
    if (blank) continue;
    if (c === null || p === null) {
      incomplete++;
      continue;
    }
    complete++;
    cartons.push(c);
    qty.push(mul(c, p, 6));
    net.push(parseNum(r.netWeightKg));
    gross.push(parseNum(r.grossWeightKg));
  }
  const all = (xs: Array<number | null>) => (xs.length && xs.every((x) => x !== null) ? sum(xs as number[]) : null);
  return { complete, incomplete, cartons: sum(cartons), quantity: sum(qty), net: all(net), gross: all(gross) };
}

/* ───────────── Interest bars (calculator) ───────────── */

export const DELAY_CHIPS = [5, 10, 20, 30, 45, 60] as const;

/** Days shown in the interest chart: the standard set plus the current delay (if it is not in the set). */
export function chartDays(current: number | null): number[] {
  const base: number[] = [...DELAY_CHIPS];
  if (current !== null && current > 0 && !base.includes(current)) base.push(current);
  return base.sort((a, b) => a - b);
}

/* ───────────── Chat history ───────────── */

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

/** Messages to send to POST /api/deals/:id/chat: non-empty, last 40, each ≤ 8000 chars (backend limits). */
export function chatPayload(messages: ChatMessage[]): ChatMessage[] {
  return messages
    .filter((m) => m.content.trim().length > 0)
    .slice(-40)
    .map((m) => ({ role: m.role, content: m.content.length > 8000 ? m.content.slice(0, 8000) : m.content }));
}

/** Validate what comes back from sessionStorage. */
export function parseStoredChat(raw: string | null): ChatMessage[] {
  if (!raw) return [];
  try {
    const v: unknown = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    return v
      .filter((m): m is ChatMessage => !!m && typeof m === "object" && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
      .slice(-60);
  } catch {
    return [];
  }
}

/* ───────────── Printable drafts (DraftPaper) ───────────── */

/**
 * Thousands separator on paper: four-per-em space (U+2005). In Onest at 13 px it is 3.2 px — thinner than a word
 * space (3.6 px) yet readable with tabular digits (U+202F is only 1.8 px and makes "100000" look glued).
 * Paper cells are nowrap, so a number never breaks.
 */
export const THIN = String.fromCharCode(0x2005);
const SEP = String.fromCharCode(0x20, 0xa0, 0x202f, 0x2005);

const groupInt = (s: string) => s.replace(/\B(?=(\d{3})+(?!\d))/g, THIN);

/**
 * One number style for every figure on a printed draft: thin-space thousands, dot decimals.
 * `money` always shows cents ("500 000.00", "5.00"); everything else shows decimals only when they carry
 * information ("19 500", "19 500.5"). Display only — the stored value is never changed.
 */
export function paperNum(n: number, money = false): string {
  if (!Number.isFinite(n)) return "";
  const abs = Math.abs(n);
  const fixed = money ? abs.toFixed(2) : String(Number(abs.toFixed(3)));
  const [i, f] = fixed.split(".");
  return `${n < 0 ? "−" : ""}${groupInt(i)}${f ? `.${f}` : ""}`;
}

const CURRENCY_RE = /\b(USD|EUR|GBP|UZS|RUB|CNY|CHF|JPY|KZT|TRY|AED)\b|[$€£]/;
const NUMBER_TOKEN = new RegExp(String.raw`(?<![\w./-])(\d{1,3}(?:[${SEP}]\d{3})+|\d+)(?:\.(\d+))?(?![\w/-])`, "g");

/**
 * Re-renders the numbers inside a server-made total ("21 000.00 KG", "USD 500 000.00", "1 000 CTN") in the paper
 * style: "21 000 KG", "USD 500 000.00", "1 000 CTN". Words stay untouched; money keeps its cents.
 */
export function paperValue(value: string): string {
  const money = CURRENCY_RE.test(value);
  return value.replace(NUMBER_TOKEN, (m: string, int: string, frac: string | undefined) => {
    const n = Number(`${int.replace(new RegExp(`[${SEP}]`, "g"), "")}${frac ? `.${frac}` : ""}`);
    return Number.isFinite(n) ? paperNum(n, money) : m;
  });
}
