/**
 * Normalization of raw document text into typed values.
 * Rule: never guess silently — anything that can be read two ways is flagged `ambiguous`.
 */
import Decimal from "decimal.js";
import { isValidIso } from "./dates";

/* ───────────── numbers ───────────── */

/**
 * Parse a number written in any common format.
 *  "100 000" → 100000; "21 000,00" → 21000; "1.000,50" → 1000.5; "1,000.50" → 1000.5
 *  "1,000" → 1000 but ambiguous (could be 1,0 in a comma-decimal locale) unless `opts.decimal` is given.
 *  "1.000" → 1 but ambiguous (could be one thousand) unless `opts.decimal` is given.
 */
export function parseNumber(raw: string, opts?: { decimal?: "," | "." }): { value: number | null; ambiguous: boolean } {
  if (raw == null) return { value: null, ambiguous: false };
  let s = String(raw).normalize("NFKC").trim();
  if (!s) return { value: null, ambiguous: false };
  // keep only the first numeric run (with separators and sign)
  const m = /[-−–]?\s?\d[\d\s.,'’  ]*/.exec(s);
  if (!m) return { value: null, ambiguous: false };
  s = m[0].replace(/[−–]/g, "-");
  const negative = s.startsWith("-");
  s = s.replace(/^-\s?/, "");
  // spaces and apostrophes are always thousands separators
  s = s.replace(/[\s'’  ]/g, "");
  s = s.replace(/[.,]+$/, ""); // trailing punctuation ("100.")
  if (!s) return { value: null, ambiguous: false };

  let ambiguous = false;
  let normalized: string;
  const hasComma = s.includes(",");
  const hasDot = s.includes(".");

  if (hasComma && hasDot) {
    const lastComma = s.lastIndexOf(",");
    const lastDot = s.lastIndexOf(".");
    const dec = lastComma > lastDot ? "," : ".";
    const thou = dec === "," ? "." : ",";
    const parts = s.split(dec);
    if (parts.length !== 2) return { value: null, ambiguous: true };
    normalized = parts[0].split(thou).join("") + "." + parts[1];
  } else if (hasComma || hasDot) {
    const sep = hasComma ? "," : ".";
    const parts = s.split(sep);
    if (parts.length > 2) {
      // repeated separator → thousands ("1,000,000" / "1.000.000"); groups must be 3 digits
      if (!parts.slice(1).every((p) => p.length === 3)) return { value: null, ambiguous: true };
      normalized = parts.join("");
    } else {
      const [intPart, frac] = parts;
      if (opts?.decimal) {
        normalized = opts.decimal === sep ? `${intPart}.${frac}` : `${intPart}${frac}`;
      } else if (frac.length === 3 && intPart.length >= 1 && intPart !== "0") {
        // "1,000" / "1.000": thousands or decimal? Best guess by separator, flag ambiguous.
        ambiguous = true;
        normalized = sep === "," ? `${intPart}${frac}` : `${intPart}.${frac}`;
      } else {
        normalized = `${intPart}.${frac}`;
      }
    }
  } else {
    normalized = s;
  }
  if (!/^\d+(\.\d+)?$/.test(normalized)) return { value: null, ambiguous: true };
  const value = new Decimal(normalized).times(negative ? -1 : 1).toNumber();
  return { value, ambiguous };
}

/* ───────────── weights ───────────── */

const TON_RE = /^(t|tn|tns|ton|tons|tonne|tonnes|mt|m\.t\.|т|тн|тонн|тонна|тонны|tonna)$/i;
const KG_RE = /^(kg|kgs|kilo|kilos|kilogram|kilograms|кг|kilogramm)$/i;
const G_RE = /^(g|gr|grams|г|гр)$/i;
const LB_RE = /^(lb|lbs|pound|pounds)$/i;

/** "21 t" → 21000; "21 000 kg" → 21000; "21000 KGS" → 21000; "21 000" (no unit) → 21000, ambiguous. */
export function parseWeightKg(raw: string, opts?: { decimal?: "," | "." }): { kg: number | null; ambiguous: boolean } {
  if (raw == null) return { kg: null, ambiguous: false };
  const s = String(raw).normalize("NFKC").trim();
  const num = parseNumber(s, opts);
  if (num.value == null) return { kg: null, ambiguous: num.ambiguous };
  const nm = /[-−–]?\s?\d[\d\s.,'’  ]*/.exec(s);
  let unit = "";
  if (nm) {
    const after = s.slice(nm.index + nm[0].length).trim();
    const before = s.slice(0, nm.index).trim();
    const a = /^([A-Za-zА-Яа-яЁё.]+)/.exec(after)?.[1];
    const b = /([A-Za-zА-Яа-яЁё.]+)\s*:?$/.exec(before)?.[1];
    const isUnit = (u?: string) => !!u && [TON_RE, KG_RE, G_RE, LB_RE].some((re) => re.test(u.replace(/\.$/, "")));
    unit = (a ?? (isUnit(b) ? b : "") ?? "").replace(/\.$/, "").toLowerCase();
  }
  const v = new Decimal(num.value);
  if (!unit) return { kg: num.value, ambiguous: true };
  if (TON_RE.test(unit)) return { kg: v.times(1000).toNumber(), ambiguous: num.ambiguous };
  if (KG_RE.test(unit)) return { kg: num.value, ambiguous: num.ambiguous };
  if (G_RE.test(unit)) return { kg: v.div(1000).toNumber(), ambiguous: num.ambiguous };
  if (LB_RE.test(unit)) return { kg: v.times("0.45359237").toDecimalPlaces(3).toNumber(), ambiguous: true };
  return { kg: num.value, ambiguous: true };
}

/** Convert a value with a stated unit to kg (unit may be null → assumed already kg). */
export function toKg(value: number, unit: string | null | undefined): number {
  if (!unit) return value;
  const u = unit.trim().toLowerCase().replace(/\.$/, "");
  if (TON_RE.test(u)) return new Decimal(value).times(1000).toNumber();
  if (G_RE.test(u)) return new Decimal(value).div(1000).toNumber();
  if (LB_RE.test(u)) return new Decimal(value).times("0.45359237").toDecimalPlaces(3).toNumber();
  return value;
}

/* ───────────── dates ───────────── */

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6,
  jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11,
  dec: 12, december: 12,
  янв: 1, января: 1, январь: 1, фев: 2, февраля: 2, февраль: 2, мар: 3, марта: 3, март: 3, апр: 4, апреля: 4, апрель: 4,
  мая: 5, май: 5, июн: 6, июня: 6, июнь: 6, июл: 7, июля: 7, июль: 7, авг: 8, августа: 8, август: 8,
  сен: 9, сент: 9, сентября: 9, сентябрь: 9, окт: 10, октября: 10, октябрь: 10, ноя: 11, нояб: 11, ноября: 11, ноябрь: 11,
  дек: 12, декабря: 12, декабрь: 12,
  yanvar: 1, fevral: 2, aprel: 4, iyun: 6, iyul: 7, avgust: 8, sentabr: 9, oktabr: 10, noyabr: 11, dekabr: 12,
};

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function fullYear(y: number): number {
  return y < 100 ? 2000 + y : y;
}

function build(y: number, m: number, d: number): string | null {
  const iso = `${fullYear(y)}-${pad(m)}-${pad(d)}`;
  return isValidIso(iso) ? iso : null;
}

/**
 * Parse a date. Without `format`:
 *  ISO "2026-11-18" → exact; "18.11.2026" (dots) → DMY; "18 NOV 2026" / "18 ноября 2026" → exact;
 *  "03/04/26" (slashes/dashes, both parts ≤ 12) → ambiguous, iso null — never guess the month.
 *  "18/11/2026" → 2026-11-18 (only one valid reading).
 * Six digits "261120" are read as MT700 YYMMDD only when format === "YMD".
 */
export function parseDate(raw: string, format?: "DMY" | "MDY" | "YMD" | null): { iso: string | null; ambiguous: boolean } {
  if (raw == null) return { iso: null, ambiguous: false };
  const s = String(raw).normalize("NFKC").trim().toLowerCase();
  if (!s) return { iso: null, ambiguous: false };

  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[t\s].*)?$/.exec(s);
  if (m) return { iso: build(+m[1], +m[2], +m[3]), ambiguous: false };

  m = /^(\d{6})$/.exec(s);
  if (m) {
    if (format === "YMD") return { iso: build(+s.slice(0, 2), +s.slice(2, 4), +s.slice(4, 6)), ambiguous: false };
    if (format === "DMY") return { iso: build(+s.slice(4, 6), +s.slice(2, 4), +s.slice(0, 2)), ambiguous: false };
    return { iso: null, ambiguous: true };
  }
  m = /^(\d{8})$/.exec(s);
  if (m) {
    if (format === "DMY") return { iso: build(+s.slice(4, 8), +s.slice(2, 4), +s.slice(0, 2)), ambiguous: false };
    return { iso: build(+s.slice(0, 4), +s.slice(4, 6), +s.slice(6, 8)), ambiguous: false };
  }

  // textual month: "18 nov 2026", "18 ноября 2026 г.", "nov 18, 2026"
  m = /^(\d{1,2})[\s.-]*([a-zа-яё']+)\.?[\s.,-]*(\d{2,4})/.exec(s);
  if (m && MONTHS[m[2]] != null) return { iso: build(+m[3], MONTHS[m[2]], +m[1]), ambiguous: false };
  m = /^([a-zа-яё']+)\.?\s+(\d{1,2}),?\s+(\d{2,4})/.exec(s);
  if (m && MONTHS[m[1]] != null) return { iso: build(+m[3], MONTHS[m[1]], +m[2]), ambiguous: false };

  m = /^(\d{1,4})([./-])(\d{1,2})\2(\d{1,4})$/.exec(s);
  if (!m) return { iso: null, ambiguous: true };
  const a = +m[1];
  const sep = m[2];
  const b = +m[3];
  const c = +m[4];
  if (m[1].length === 4) return { iso: build(a, b, c), ambiguous: false }; // YYYY.MM.DD
  if (format === "DMY") return { iso: build(c, b, a), ambiguous: false };
  if (format === "MDY") return { iso: build(c, a, b), ambiguous: false };
  if (format === "YMD") return { iso: build(a, b, c), ambiguous: false };
  if (sep === ".") return { iso: build(c, b, a), ambiguous: false }; // dotted dates are DMY in UZ/RU/DE practice
  const dmy = a <= 31 && b <= 12 ? build(c, b, a) : null;
  const mdy = a <= 12 && b <= 31 ? build(c, a, b) : null;
  if (dmy && mdy && dmy !== mdy) return { iso: null, ambiguous: true };
  return { iso: dmy ?? mdy, ambiguous: false };
}

/* ───────────── parties ───────────── */

const CYR_TO_LAT: Record<string, string> = {
  А: "A", В: "B", Е: "E", К: "K", М: "M", Н: "H", О: "O", Р: "P", С: "C", Т: "T", Х: "X", У: "Y",
  а: "a", е: "e", о: "o", р: "p", с: "c", у: "y", х: "x", к: "k", м: "m", т: "t", в: "b", н: "h",
};

const LEGAL_FORMS: Array<[RegExp, string]> = [
  [/\blimited liability company\b/g, "llc"],
  [/\bl\s*\.?\s*l\s*\.?\s*c\b\.?/g, "llc"],
  [/\bооо\b/g, "llc"],
  [/\bmchj\b/g, "llc"],
  [/\bxk\b/g, "llc"],
  [/\bgesellschaft mit beschränkter haftung\b/g, "gmbh"],
  [/\bg\s*\.?\s*m\s*\.?\s*b\s*\.?\s*h\b\.?/g, "gmbh"],
  [/\bltd\b\.?/g, "ltd"],
  [/\blimited\b/g, "ltd"],
  [/\bjsc\b/g, "jsc"],
  [/\bао\b/g, "jsc"],
];

/** A word that mixes Latin and Cyrillic letters (e.g. "GmbН" with Cyrillic Н) is a red flag. */
export function hasMixedScript(text: string): boolean {
  return text.split(/[\s,.;:()"'«»/-]+/).some((w) => /[A-Za-z]/.test(w) && /[Ѐ-ӿ]/.test(w));
}

export function normalizeParty(name: string): { key: string; mixedScript: boolean } {
  const src = String(name ?? "").normalize("NFKC");
  const mixedScript = hasMixedScript(src);
  let s = src;
  if (mixedScript) {
    // only for the key: map homoglyphs inside mixed words so the key stays comparable
    s = s
      .split(/(\s+)/)
      .map((w) => (/[A-Za-z]/.test(w) && /[Ѐ-ӿ]/.test(w) ? w.replace(/[Ѐ-ӿ]/g, (ch) => CYR_TO_LAT[ch] ?? ch) : w))
      .join("");
  }
  s = s.toLowerCase().replace(/[«»"“”„'`’]/g, "");
  for (const [re, rep] of LEGAL_FORMS) s = s.replace(re, rep);
  s = s.replace(/[^\p{L}\p{N}]+/gu, " ").replace(/\s+/g, " ").trim();
  return { key: s, mixedScript };
}

/* ───────────── references ───────────── */

/** Uppercase, strip spaces, unify dashes. Leading zeros are kept: "INV-0045" ≠ "INV-045". */
export function normalizeRef(ref: string): string {
  return String(ref ?? "")
    .normalize("NFKC")
    .toUpperCase()
    .replace(/[‐‑‒–—−_]/g, "-")
    .replace(/[\s  ]+/g, "")
    .replace(/^(NO\.?|№|#)/, "");
}

/* ───────────── currency ───────────── */

const ISO_CURRENCIES = [
  "USD", "EUR", "UZS", "RUB", "GBP", "CNY", "CHF", "JPY", "KZT", "TRY", "AED", "KRW", "INR", "CAD", "AUD", "KGS", "TJS", "TMT", "AZN", "PLN",
];

/** "USD" / "US$" / "доллар США" → USD; "€" → EUR; "$" alone → ambiguous (USD? CAD? AUD?). */
export function currencyCode(raw: string): { code: string | null; ambiguous: boolean } {
  const s = String(raw ?? "").normalize("NFKC").trim();
  if (!s) return { code: null, ambiguous: false };
  const up = s.toUpperCase();
  const iso = ISO_CURRENCIES.find((c) => new RegExp(`(^|[^A-Z])${c}([^A-Z]|$)`).test(up));
  if (iso) return { code: iso, ambiguous: false };
  if (/US\s?\$|U\.S\.\s?DOLLAR|US DOLLAR|ДОЛЛАР(ОВ|А|Ы)?\s+США|AQSH\s+DOLLARI/.test(up)) return { code: "USD", ambiguous: false };
  if (/€|EURO|ЕВРО|YEVRO/.test(up)) return { code: "EUR", ambiguous: false };
  if (/СУМ|SO['’`]?M\b|SUM\b/.test(up)) return { code: "UZS", ambiguous: false };
  if (/₽|РУБ/.test(up)) return { code: "RUB", ambiguous: false };
  if (/£/.test(up)) return { code: "GBP", ambiguous: false };
  if (/\$|DOLLAR|ДОЛЛАР/.test(up)) return { code: null, ambiguous: true };
  return { code: null, ambiguous: true };
}

/* ───────────── text helpers used by rules ───────────── */

/** Lowercase tokens with simple plural stripping; keeps "100%" and "90/10" composition tokens. */
export function tokens(text: string): string[] {
  return String(text ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[«»"“”„'`’()[\],;:]/g, " ")
    .split(/\s+/)
    .map((t) => t.replace(/^[.\-]+|[.\-]+$/g, ""))
    .filter(Boolean)
    .map((t) => (t.length > 3 && t.endsWith("s") && !t.endsWith("ss") ? t.slice(0, -1) : t));
}

const PLACE_ALIASES: Record<string, string> = {
  toshkent: "tashkent", ташкент: "tashkent", tashkent: "tashkent",
  берлин: "berlin", berlin: "berlin",
  germany: "germany", deutschland: "germany", германия: "germany", germaniya: "germany", de: "germany",
  uzbekistan: "uzbekistan", узбекистан: "uzbekistan", "o'zbekiston": "uzbekistan", ozbekiston: "uzbekistan", uzbekiston: "uzbekistan",
  "republic": "", of: "", the: "", city: "", "г": "", "город": "", "shahri": "", uz: "uzbekistan",
};

/** Normalized place tokens: "TASHKENT, UZBEKISTAN" → ["tashkent","uzbekistan"]. */
export function placeTokens(text: string): string[] {
  return String(text ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .split(/[\s,./()-]+/)
    .filter(Boolean)
    .map((t) => (t in PLACE_ALIASES ? PLACE_ALIASES[t] : t))
    .filter((t) => t && !/^\d+$/.test(t));
}

const COUNTRY_ALIASES: Record<string, string> = {
  uzbekistan: "UZ", "republic of uzbekistan": "UZ", "o'zbekiston": "UZ", ozbekiston: "UZ", "o‘zbekiston": "UZ", узбекистан: "UZ",
  "республика узбекистан": "UZ", uz: "UZ",
  germany: "DE", deutschland: "DE", германия: "DE", de: "DE", "federal republic of germany": "DE",
  china: "CN", "people's republic of china": "CN", китай: "CN", cn: "CN",
  turkey: "TR", türkiye: "TR", турция: "TR", tr: "TR",
  russia: "RU", "russian federation": "RU", россия: "RU", ru: "RU",
  kazakhstan: "KZ", казахстан: "KZ", kz: "KZ",
  india: "IN", индия: "IN",
  bangladesh: "BD", бангладеш: "BD",
};

/** Country name → ISO-2 code when known, else the normalized lowercase name. */
export function normalizeCountry(text: string): string {
  const s = String(text ?? "").normalize("NFKC").toLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, " ").trim();
  return COUNTRY_ALIASES[s] ?? s;
}
