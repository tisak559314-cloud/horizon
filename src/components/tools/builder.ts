/**
 * Builder form model (pure): which inputs each draft type needs, form ⇄ DraftInput conversion and validation.
 * Tested in tools.test.ts. The UI is DocumentBuilder.tsx.
 */
import type { DocType, DraftDocType, DraftInput, Lang, LcTerms } from "@/lib/types";
import { emptyPackageRow, formNum, parseInt0, parseNum, type PackageRowInput } from "./format";

export const DRAFT_TYPES: DraftDocType[] = ["INVOICE", "PACKING_LIST", "CERT_ORIGIN_APPLICATION", "CMR_INSTRUCTIONS", "COVER_LETTER"];

/** Icon per draft type (DocTypeIcon). */
export const DRAFT_ICON: Record<DraftDocType, DocType> = {
  INVOICE: "INVOICE",
  PACKING_LIST: "PACKING_LIST",
  CERT_ORIGIN_APPLICATION: "CERT_ORIGIN",
  CMR_INSTRUCTIONS: "CMR",
  COVER_LETTER: "OTHER",
};

export type Section = "ids" | "kitIds" | "invoiceRef" | "qtyPrice" | "packages" | "weights" | "transport" | "marks" | "notes";

/** Where the builder opens: a document type (step 2 directly) or "SET" (the whole set from one form). */
export type BuilderStart = DraftDocType | "SET";

/** `?type=` value → start. Unknown values are ignored (step 1). */
export function parseBuilderParam(v: string | string[] | null | undefined): BuilderStart | null {
  const x = (Array.isArray(v) ? v[0] : v)?.trim().toUpperCase();
  if (!x) return null;
  if (x === "SET" || x === "ALL" || x === "KIT") return "SET";
  return (DRAFT_TYPES as string[]).includes(x) ? (x as DraftDocType) : null;
}

/** One shared form for «Собрать весь комплект»: invoice number + date, quantity × price, packing, weights, transport, marks. */
export const KIT_SECTIONS: Section[] = ["kitIds", "qtyPrice", "packages", "weights", "transport", "marks"];

export const SECTIONS: Record<DraftDocType, Section[]> = {
  INVOICE: ["ids", "qtyPrice", "marks", "notes"],
  PACKING_LIST: ["ids", "invoiceRef", "packages", "weights", "marks", "notes"],
  CERT_ORIGIN_APPLICATION: ["ids", "invoiceRef", "packages", "weights", "notes"],
  CMR_INSTRUCTIONS: ["ids", "invoiceRef", "packages", "weights", "transport", "marks", "notes"],
  COVER_LETTER: ["ids", "invoiceRef", "qtyPrice", "notes"],
};

export interface BuilderForm {
  docNumber: string;
  docDate: string;
  invoiceNumber: string;
  packages: Array<PackageRowInput & { id: number }>;
  quantity: string;
  unitPrice: string;
  netWeightKg: string;
  grossWeightKg: string;
  shipmentDate: string;
  vehicleNumber: string;
  carrierName: string;
  marks: string;
  notes: string;
}

export function emptyForm(newId: () => number): BuilderForm {
  return {
    docNumber: "",
    docDate: "",
    invoiceNumber: "",
    packages: [{ ...emptyPackageRow(), id: newId() }],
    quantity: "",
    unitPrice: "",
    netWeightKg: "",
    grossWeightKg: "",
    shipmentDate: "",
    vehicleNumber: "",
    carrierName: "",
    marks: "",
    notes: "",
  };
}

const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));

/**
 * DraftInput (from a saved draft) → form, for «Изменить данные». Numbers come back in the style they are typed
 * («1 000», «4 800,5»), not as raw «1000» / «4800.5».
 */
export function formFromInput(input: DraftInput, newId: () => number, lang: Lang = "ru"): BuilderForm {
  const f = emptyForm(newId);
  const n = (v: number | null | undefined) => formNum(v, lang);
  return {
    ...f,
    docNumber: s(input.docNumber),
    docDate: s(input.docDate),
    invoiceNumber: s(input.invoiceNumber),
    packages: input.packages?.length
      ? input.packages.map((p) => ({
          id: newId(),
          description: s(p.description),
          cartons: n(p.cartons),
          pcsPerCarton: n(p.pcsPerCarton),
          netWeightKg: n(p.netWeightKg),
          grossWeightKg: n(p.grossWeightKg),
        }))
      : f.packages,
    quantity: n(input.quantity),
    unitPrice: n(input.unitPrice),
    netWeightKg: n(input.netWeightKg),
    grossWeightKg: n(input.grossWeightKg),
    shipmentDate: s(input.shipmentDate),
    vehicleNumber: s(input.vehicleNumber),
    carrierName: s(input.carrierName),
    marks: s(input.marks),
    notes: s(input.notes),
  };
}

/** Error codes → i18n keys `tools.b.err.<code>`. Keyed by form field ("packages.<rowIndex>" for rows). */
export type FormErrors = Partial<Record<string, "number" | "integer" | "positive" | "required" | "row" | "date" | "rowsRequired">>;

/** Error keys shown inside each form section — a section with a red field never shows the «done» check. */
export function sectionHasError(section: Section, errors: FormErrors): boolean {
  const keys = Object.keys(errors).filter((k) => errors[k]);
  const has = (...ks: string[]) => ks.some((k) => keys.includes(k));
  switch (section) {
    case "ids":
    case "kitIds":
      return has("docDate");
    case "qtyPrice":
      return has("quantity", "unitPrice");
    case "packages":
      return keys.some((k) => k === "packages" || k.startsWith("packages."));
    case "weights":
      return has("netWeightKg", "grossWeightKg");
    case "transport":
      return has("shipmentDate");
    default:
      return false;
  }
}

/**
 * The invoice number the LC itself quotes (e.g. the certificate of origin must indicate «INVOICE NUMBER INV-045»).
 * Offered as a «Как в LC» chip, never filled in. null when the LC names none or names different ones.
 */
export function lcInvoiceNumber(terms: Pick<LcTerms, "requiredDocuments" | "additionalConditions">): string | null {
  const texts = [...(terms.requiredDocuments ?? []).map((d) => d.description), ...(terms.additionalConditions ?? []).map((c) => c.text)];
  const found = new Set<string>();
  const re = /\bINVOICE\s+(?:NUMBER|NO\.?|N[°º]|#)\s*:?\s*([A-Z0-9][A-Z0-9\-\/]*\d[A-Z0-9\-\/]*)/gi;
  for (const t of texts) for (const m of (t ?? "").matchAll(re)) found.add(m[1].toUpperCase().replace(/[-/]+$/, ""));
  return found.size === 1 ? [...found][0] : null;
}

/**
 * What a document cannot be built without (otherwise the draft goes out with empty boxes and the pre-check only
 * says «value missing»): packing list — cartons × pcs per carton and both weights; certificate application and
 * CMR instructions — the packages and the gross weight. A weight counts when it is typed as a total or every
 * filled row has it.
 */
export const REQUIRED_PACKING: Partial<Record<DraftDocType, { net: boolean; gross: boolean }>> = {
  PACKING_LIST: { net: true, gross: true },
  CERT_ORIGIN_APPLICATION: { net: false, gross: true },
  CMR_INSTRUCTIONS: { net: false, gross: true },
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Builds the POST body input for the chosen type. Only inputs of that type are sent; nothing is invented. */
export function toDraftInput(type: DraftDocType, f: BuilderForm): { input: DraftInput; errors: FormErrors } {
  const sec = new Set(SECTIONS[type]);
  const errors: FormErrors = {};
  const input: DraftInput = {};
  const text = (v: string) => (v.trim() ? v.trim() : null);
  const numField = (key: keyof BuilderForm, v: string, opts: { int?: boolean; required?: boolean; positive?: boolean } = {}): number | null => {
    if (!v.trim()) {
      if (opts.required) errors[key] = "required";
      return null;
    }
    const n = opts.int ? parseInt0(v) : parseNum(v);
    if (n === null) errors[key] = opts.int ? "integer" : "number";
    else if (opts.positive && n <= 0) {
      errors[key] = "positive";
      return null;
    }
    return n;
  };
  const dateField = (key: keyof BuilderForm, v: string): string | null => {
    if (!v.trim()) return null;
    if (!DATE_RE.test(v.trim())) {
      errors[key] = "date";
      return null;
    }
    return v.trim();
  };

  if (sec.has("ids")) {
    input.docNumber = text(f.docNumber);
    input.docDate = dateField("docDate", f.docDate);
  }
  if (sec.has("invoiceRef")) input.invoiceNumber = text(f.invoiceNumber);
  if (sec.has("qtyPrice")) {
    const required = type === "INVOICE";
    // «0 × 5,00 = 0» is never a document: a typed quantity or price must be more than zero
    input.quantity = numField("quantity", f.quantity, { required, positive: true });
    input.unitPrice = numField("unitPrice", f.unitPrice, { required, positive: true });
  }
  if (sec.has("packages")) {
    const rows: NonNullable<DraftInput["packages"]> = [];
    f.packages.forEach((r, i) => {
      const blank = !r.cartons.trim() && !r.pcsPerCarton.trim() && !r.netWeightKg.trim() && !r.grossWeightKg.trim() && !r.description.trim();
      if (blank) return;
      const c = parseInt0(r.cartons);
      const p = parseNum(r.pcsPerCarton);
      const net = r.netWeightKg.trim() ? parseNum(r.netWeightKg) : null;
      const gross = r.grossWeightKg.trim() ? parseNum(r.grossWeightKg) : null;
      if (c === null || p === null || c <= 0 || p <= 0 || (r.netWeightKg.trim() && net === null) || (r.grossWeightKg.trim() && gross === null)) {
        errors[`packages.${i}`] = "row";
        return;
      }
      rows.push({ description: text(r.description), cartons: c, pcsPerCarton: p, netWeightKg: net, grossWeightKg: gross });
    });
    if (rows.length) input.packages = rows;
    const hasRowError = Object.keys(errors).some((k) => k.startsWith("packages."));
    if (REQUIRED_PACKING[type] && !rows.length && !hasRowError) errors.packages = "rowsRequired";
  }
  if (sec.has("weights")) {
    input.netWeightKg = numField("netWeightKg", f.netWeightKg);
    input.grossWeightKg = numField("grossWeightKg", f.grossWeightKg);
    const need = REQUIRED_PACKING[type];
    const rows = input.packages ?? [];
    const byRows = (k: "netWeightKg" | "grossWeightKg") => rows.length > 0 && rows.every((r) => r[k] !== null && r[k] !== undefined);
    if (need?.net && !f.netWeightKg.trim() && !byRows("netWeightKg")) errors.netWeightKg = "required";
    if (need?.gross && !f.grossWeightKg.trim() && !byRows("grossWeightKg")) errors.grossWeightKg = "required";
  }
  if (sec.has("transport")) {
    input.shipmentDate = dateField("shipmentDate", f.shipmentDate);
    input.vehicleNumber = text(f.vehicleNumber);
    input.carrierName = text(f.carrierName);
  }
  if (sec.has("marks")) input.marks = text(f.marks);
  if (sec.has("notes")) input.notes = text(f.notes);

  // drop nulls — the backend treats absent and null the same, but a smaller body is easier to read in history
  for (const k of Object.keys(input) as Array<keyof DraftInput>) if (input[k] === null) delete input[k];
  return { input, errors };
}

/**
 * The same shared form → DraftInput for each of the five documents. The invoice gets the invoice number as its own
 * number; the other documents reference it. Errors of all documents are merged (same field keys).
 */
export function kitInputs(f: BuilderForm): { inputs: Record<DraftDocType, DraftInput>; errors: FormErrors } {
  const errors: FormErrors = {};
  const inputs = {} as Record<DraftDocType, DraftInput>;
  for (const type of DRAFT_TYPES) {
    const form: BuilderForm = { ...f, docNumber: type === "INVOICE" ? f.invoiceNumber : "", notes: "" };
    const r = toDraftInput(type, form);
    inputs[type] = r.input;
    for (const [k, v] of Object.entries(r.errors)) if (v && !errors[k]) errors[k] = v;
  }
  return { inputs, errors };
}

/** Net/gross used for the "net > gross" warning: typed totals win, else row sums. */
export function effectiveWeights(f: BuilderForm, rowNet: number | null, rowGross: number | null): { net: number | null; gross: number | null } {
  const net = f.netWeightKg.trim() ? parseNum(f.netWeightKg) : rowNet;
  const gross = f.grossWeightKg.trim() ? parseNum(f.grossWeightKg) : rowGross;
  return { net, gross };
}
