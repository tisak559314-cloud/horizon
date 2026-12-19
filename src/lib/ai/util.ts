/** Shared helpers of the AI module: field value types, fact builders, number/date reading, localized strings. */
import { currencyCode, parseDate, parseNumber, parseWeightKg } from "@/lib/engine/normalize";
import type { DocType, ExtractedFact, FactStatus, FactValueType, FieldKey, Lang } from "@/lib/types";

export type L10n = Record<Lang, string>;
export function L(lang: Lang, s: L10n): string {
  return s[lang] ?? s.ru;
}

export const FIELD_TYPES: Record<FieldKey, FactValueType> = {
  doc_number: "text",
  doc_date: "date",
  lc_number_ref: "text",
  invoice_number_ref: "text",
  seller_name: "text",
  seller_address: "text",
  buyer_name: "text",
  buyer_address: "text",
  consignee_name: "text",
  notify_party: "text",
  issuer_name: "text",
  goods_description: "text",
  currency: "text",
  unit_price: "money",
  total_quantity: "quantity",
  quantity_unit: "text",
  total_amount: "money",
  discount_amount: "money",
  charges_amount: "money",
  incoterms: "text",
  origin_country: "text",
  total_packages: "quantity",
  package_unit: "text",
  net_weight: "weight",
  gross_weight: "weight",
  place_of_receipt: "text",
  place_of_dispatch: "text",
  place_of_delivery: "text",
  shipment_date: "date",
  carrier_name: "text",
  vehicle_number: "text",
  signed: "boolean",
  stamp_present: "boolean",
  carrier_mark_present: "boolean",
  corrections_present: "boolean",
  corrections_authenticated: "boolean",
  "item.description": "text",
  "item.quantity": "quantity",
  "item.unit": "text",
  "item.unit_price": "money",
  "item.amount": "money",
  "item.cartons": "quantity",
  "item.pcs_per_carton": "quantity",
  "item.net_weight": "weight",
  "item.gross_weight": "weight",
};

/** Fields each document type is expected to carry (used for AI schemas and for "missing" marks). */
export const DOC_FIELDS: Partial<Record<DocType, FieldKey[]>> = {
  INVOICE: [
    "doc_number", "doc_date", "lc_number_ref", "seller_name", "seller_address", "buyer_name", "buyer_address",
    "consignee_name", "goods_description", "currency", "unit_price", "total_quantity", "quantity_unit", "total_amount",
    "discount_amount", "charges_amount", "incoterms", "origin_country", "signed", "stamp_present", "corrections_present",
    "item.description", "item.quantity", "item.unit", "item.unit_price", "item.amount",
  ],
  PACKING_LIST: [
    "doc_number", "doc_date", "invoice_number_ref", "lc_number_ref", "seller_name", "buyer_name", "consignee_name",
    "goods_description", "total_packages", "package_unit", "total_quantity", "quantity_unit", "net_weight", "gross_weight",
    "signed", "corrections_present",
    "item.description", "item.cartons", "item.pcs_per_carton", "item.quantity", "item.net_weight", "item.gross_weight",
  ],
  CMR: [
    "doc_number", "doc_date", "seller_name", "seller_address", "consignee_name", "place_of_receipt", "shipment_date",
    "place_of_delivery", "goods_description", "total_packages", "package_unit", "gross_weight", "carrier_name",
    "vehicle_number", "invoice_number_ref", "lc_number_ref", "signed", "carrier_mark_present", "stamp_present",
    "corrections_present",
  ],
  CERT_ORIGIN: [
    "doc_number", "doc_date", "issuer_name", "seller_name", "seller_address", "consignee_name", "origin_country",
    "goods_description", "total_packages", "package_unit", "gross_weight", "net_weight", "invoice_number_ref",
    "lc_number_ref", "place_of_dispatch", "place_of_delivery", "signed", "stamp_present", "corrections_present",
  ],
  BILL_OF_LADING: [
    "doc_number", "doc_date", "seller_name", "consignee_name", "notify_party", "place_of_receipt", "place_of_dispatch",
    "place_of_delivery", "shipment_date", "goods_description", "total_packages", "package_unit", "gross_weight",
    "carrier_name", "vehicle_number", "signed", "carrier_mark_present",
  ],
  AIR_WAYBILL: [
    "doc_number", "doc_date", "seller_name", "consignee_name", "place_of_dispatch", "place_of_delivery", "shipment_date",
    "goods_description", "total_packages", "gross_weight", "carrier_name", "signed", "carrier_mark_present",
  ],
  INSURANCE: [
    "doc_number", "doc_date", "issuer_name", "seller_name", "lc_number_ref", "invoice_number_ref", "currency",
    "total_amount", "goods_description", "place_of_dispatch", "place_of_delivery", "signed",
  ],
  INSPECTION: [
    "doc_number", "doc_date", "issuer_name", "seller_name", "buyer_name", "goods_description", "total_quantity",
    "quantity_unit", "total_packages", "invoice_number_ref", "lc_number_ref", "signed", "stamp_present",
  ],
  OTHER: ["doc_number", "doc_date", "issuer_name", "seller_name", "buyer_name", "goods_description", "lc_number_ref", "invoice_number_ref", "signed"],
};

/** Header fields whose absence is itself meaningful (reported as status "missing"). */
export const CORE_FIELDS: Partial<Record<DocType, FieldKey[]>> = {
  INVOICE: ["doc_number", "doc_date", "seller_name", "buyer_name", "goods_description", "currency", "total_quantity", "total_amount", "signed"],
  PACKING_LIST: ["doc_number", "doc_date", "total_packages", "total_quantity", "net_weight", "gross_weight"],
  CMR: ["doc_number", "seller_name", "consignee_name", "place_of_receipt", "shipment_date", "place_of_delivery", "total_packages", "gross_weight", "carrier_mark_present"],
  CERT_ORIGIN: ["doc_number", "doc_date", "issuer_name", "origin_country", "goods_description", "signed"],
};

export const DOC_TYPE_LIST: DocType[] = [
  "LC", "LC_AMENDMENT", "INVOICE", "PACKING_LIST", "CMR", "CERT_ORIGIN", "BILL_OF_LADING", "AIR_WAYBILL", "INSURANCE", "INSPECTION", "OTHER",
];

export function isIsoDate(s: unknown): s is string {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** First number-looking token of a string ("1 000 CTN" → "1 000", "USD 500 000.00" → "500 000.00"). */
export function numberToken(raw: string): string | null {
  const m = /\d{1,3}(?:[   ]\d{3})+(?:[.,]\d+)?|\d+(?:[.,]\d+)*/.exec(raw);
  return m ? m[0] : null;
}

export function readNumber(raw: string | null | undefined): { value: number | null; ambiguous: boolean } {
  if (!raw) return { value: null, ambiguous: false };
  const tok = numberToken(raw);
  if (!tok) return { value: null, ambiguous: false };
  try {
    return parseNumber(tok);
  } catch {
    return { value: null, ambiguous: true };
  }
}

/** Weight in kg. If the text has no unit, `defaultUnit` (from a column header such as "Net (kg)") is applied. */
export function readWeightKg(raw: string | null | undefined, defaultUnit?: string | null): { kg: number | null; ambiguous: boolean } {
  if (!raw) return { kg: null, ambiguous: false };
  try {
    const hasUnit = /\d\s*(kg|kgs|kilo|t|tn|tons?|tonnes?|mt|g|gr|lbs?|кг|т)\b/i.test(raw);
    const r = parseWeightKg(hasUnit || !defaultUnit ? raw : `${raw} ${defaultUnit}`);
    return r;
  } catch {
    return { kg: null, ambiguous: true };
  }
}

export function readDate(raw: string | null | undefined, format?: "DMY" | "MDY" | "YMD" | null): { iso: string | null; ambiguous: boolean } {
  if (!raw) return { iso: null, ambiguous: false };
  const s = raw.trim();
  // take the first date-looking fragment
  const m =
    /\d{4}-\d{1,2}-\d{1,2}/.exec(s) ??
    /\d{1,2}[\s.-]*(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?[\s.,-]*\d{2,4}/i.exec(s) ??
    /(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d{1,2},?\s+\d{2,4}/i.exec(s) ??
    /\d{1,4}[./-]\d{1,2}[./-]\d{1,4}/.exec(s) ??
    /\b\d{6}\b/.exec(s);
  try {
    return parseDate(m ? m[0] : s, format ?? null);
  } catch {
    return { iso: null, ambiguous: true };
  }
}

export function readCurrency(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const iso = /\b(USD|EUR|RUB|UZS|GBP|CNY|CHF|JPY|KZT|TRY|AED)\b/i.exec(raw);
  if (iso) return iso[1].toUpperCase();
  try {
    const r = currencyCode(raw);
    return r.ambiguous ? null : r.code;
  } catch {
    return null;
  }
}

export function readBoolean(raw: string | null | undefined): boolean | null {
  if (!raw) return null;
  const s = raw.trim().toUpperCase();
  if (/\b(NOT SIGNED|UNSIGNED|ABSENT|MISSING|NONE|NO|NOT PRESENT|WITHOUT)\b/.test(s)) return false;
  if (/\b(SIGNED|PRESENT|STAMPED|YES|AFFIXED|APPLIED)\b/.test(s)) return true;
  return null;
}

/** Unit of a quantity text: "1 000 CTN" → CTN, "99 PCS / CTN" → PCS/CTN, "100 000 PCS" → PCS. */
export function readQtyUnit(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const s = raw.toUpperCase();
  if (/(PCS|PIECES?|PC)\s*(\/|PER)\s*(CTN|CARTONS?)/.test(s)) return "PCS/CTN";
  if (/\b(CTNS?|CARTONS?)\b/.test(s)) return "CTN";
  if (/\b(PCS|PIECES?|PC|UNITS?)\b/.test(s)) return "PCS";
  if (/\b(PLTS?|PALLETS?)\b/.test(s)) return "PLT";
  if (/\b(BALES?)\b/.test(s)) return "BALE";
  if (/\b(PKGS?|PACKAGES?)\b/.test(s)) return "PKG";
  if (/\b(SETS?)\b/.test(s)) return "SET";
  if (/\b(PAIRS?|PRS)\b/.test(s)) return "PAIR";
  return null;
}

export interface FactDraft {
  field: FieldKey;
  itemKey?: string | null;
  rawText: string | null;
  page: number | null;
  quote: string | null;
  /** Explicit value (booleans, AI-provided); otherwise normalized from rawText by type. */
  value?: string | number | boolean | null;
  unit?: string | null;
  status?: FactStatus;
  confidence?: number | null;
  /** Default unit for weights without unit (e.g. from column header). */
  weightUnit?: string | null;
  currency?: string | null;
}

/**
 * Builds a normalized ExtractedFact. Raw text is always kept; ambiguous values become value=null + status "unreadable".
 * Code never "fixes" a number — it only reads it.
 */
export function makeFact(d: FactDraft, source: ExtractedFact["source"]): ExtractedFact {
  const valueType = FIELD_TYPES[d.field];
  let value: ExtractedFact["value"] = d.value ?? null;
  let unit: string | null = d.unit ?? null;
  let status: FactStatus = d.status ?? "extracted";
  const raw = d.rawText?.trim() || null;
  if (status !== "missing" && d.value === undefined) {
    switch (valueType) {
      case "number":
      case "quantity":
      case "money": {
        const r = readNumber(raw);
        value = r.value;
        if (r.ambiguous || (raw && r.value === null)) {
          value = null;
          status = "unreadable";
        }
        if (valueType === "money") unit = unit ?? d.currency ?? readCurrency(raw);
        else unit = unit ?? readQtyUnit(raw);
        break;
      }
      case "weight": {
        const r = readWeightKg(raw, d.weightUnit);
        value = r.kg;
        unit = "kg";
        if (r.ambiguous && !d.weightUnit) status = r.kg === null ? "unreadable" : status;
        if (raw && r.kg === null) status = "unreadable";
        break;
      }
      case "date": {
        const r = readDate(raw);
        value = r.iso;
        if (raw && (r.ambiguous || r.iso === null)) {
          value = null;
          status = "unreadable";
        }
        break;
      }
      case "boolean":
        value = readBoolean(raw);
        if (raw && value === null) status = "unreadable";
        break;
      case "text":
      default:
        value = raw;
    }
  }
  if (status === "missing") value = null;
  if (valueType === "weight" && value !== null) unit = "kg";
  return {
    field: d.field,
    itemKey: d.itemKey ?? null,
    valueType,
    rawText: raw,
    value,
    unit,
    page: d.page,
    bbox: null,
    quote: d.quote ? d.quote.slice(0, 300) : null,
    confidence: d.confidence ?? null,
    status,
    source,
  };
}

export function missingFact(field: FieldKey, source: ExtractedFact["source"]): ExtractedFact {
  return makeFact({ field, rawText: null, page: null, quote: null, status: "missing", confidence: null }, source);
}

/** Money formatting for printed drafts: "500 000.00". */
export function fmtMoney(n: number): string {
  const [i, f] = n.toFixed(2).split(".");
  return `${i.replace(/\B(?=(\d{3})+(?!\d))/g, " ")}.${f}`;
}
export function fmtInt(n: number): string {
  const neg = n < 0;
  const [i, f] = String(Math.abs(n)).split(".");
  return `${neg ? "-" : ""}${i.replace(/\B(?=(\d{3})+(?!\d))/g, " ")}${f ? "." + f : ""}`;
}
/** "2026-12-04" anywhere in a text → "04.12.2026" (UI date format in every language). */
export function isoDatesToDmy(text: string): string {
  return text.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (m, y, mo, d) => (isIsoDate(m) ? `${d}.${mo}.${y}` : m));
}

export function fmtDateRu(iso: string | null | undefined): string {
  if (!iso || !isIsoDate(iso)) return "—";
  const [y, m, d] = iso.split("-");
  return `${d}.${m}.${y}`;
}
const MON = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
/** Printed document date: "18 NOV 2026" (unambiguous in every locale). */
export function fmtDocDate(iso: string | null | undefined): string {
  if (!iso || !isIsoDate(iso)) return "";
  const [y, m, d] = iso.split("-");
  return `${d} ${MON[+m - 1]} ${y}`;
}
