/** Zod schemas for Claude structured outputs (kept flat: nullable scalars, enums, arrays — no records). */
import { z } from "zod";
import type { FieldKey } from "@/lib/types";
import { DOC_TYPE_LIST } from "./util";

const str = () => z.string().nullable();
const num = () => z.number().nullable();

export const DocTypeEnum = z.enum(DOC_TYPE_LIST as [string, ...string[]]);

export const ClassifySchema = z.object({
  docType: DocTypeEnum,
  reason: z.string(),
});

/*
 * LC and amendment schemas are sent WITHOUT nullable/union parameters: the structured-outputs API rejects schemas with
 * more than 16 union-typed (nullable / anyOf) parameters ("Schemas contains too many parameters with union types").
 * The LC needs ~33 optional values, so absent values use sentinels instead of null:
 *   text → ""  ·  number → -1  ·  enum → "none"  ·  yes/no → "not_stated"  ·  tolerance → {plus:-1, minus:-1}.
 * `lcWireToAi` / `amendmentWireToAi` map them back to null, so the rest of the code sees the nullable shapes below.
 */
const NONE_TEXT = 'empty string "" if not stated';
const NONE_NUM = "-1 if not stated";
const wStr = (d?: string) => z.string().describe(d ? `${d}; ${NONE_TEXT}` : NONE_TEXT);
const wNum = (d?: string) => z.number().describe(d ? `${d}; ${NONE_NUM}` : NONE_NUM);
const wDate = () => wStr("YYYY-MM-DD");
const wEnum = <const T extends readonly string[]>(values: T) => z.enum(["none", ...values] as ["none", ...T]).describe('"none" if not stated');
const QUALIFIERS = ["exact", "about", "maximum", "minimum"] as const;
const SHIP_FLAGS = ["allowed", "prohibited"] as const;
const TRANSPORT_MODES = ["road", "sea", "air", "rail", "multimodal"] as const;
// no .describe() on containers: zod would then emit $ref/$defs for their children (reused: "ref")
const wTolerance = () => z.object({
  plus: z.number().describe("plus tolerance in percent, e.g. 10; -1 if not stated"),
  minus: z.number().describe("minus tolerance in percent, e.g. 10; -1 if not stated"),
});
const wParty = () => z.object({ name: wStr(), address: wStr(), country: wStr() });
const wYesNo = () => z.enum(["yes", "no", "not_stated"]);

export const LcWireSchema = z.object({
  lcNumber: wStr(),
  formOfCredit: wStr(),
  issueDate: wDate(),
  applicableRules: wStr(),
  issuingBank: wStr(),
  advisingBank: wStr(),
  nominatedBank: wStr(),
  exporterBankRole: z.enum(["advising", "confirming", "nominated", "negotiating", "paying", "issuing", "unknown"]),
  applicant: wParty(),
  beneficiary: wParty(),
  currency: wStr("ISO 4217 code"),
  amount: wNum(),
  amountQualifier: wEnum(QUALIFIERS),
  amountTolerancePct: wTolerance(),
  goodsDescription: wStr("verbatim main goods line of the LC"),
  quantity: wNum(),
  quantityUnit: wStr(),
  quantityQualifier: wEnum(QUALIFIERS),
  quantityTolerancePct: wTolerance(),
  unitPrice: wNum(),
  incoterms: wStr('e.g. "DAP BERLIN"'),
  partialShipments: wEnum(SHIP_FLAGS),
  transhipment: wEnum(SHIP_FLAGS),
  transportMode: wEnum(TRANSPORT_MODES),
  placeOfReceipt: wStr(),
  portOfLoading: wStr(),
  portOfDischarge: wStr(),
  placeOfDelivery: wStr(),
  latestShipmentDate: wDate(),
  presentationPeriodDays: wNum(),
  expiryDate: wDate(),
  expiryPlace: wStr(),
  paymentTerms: z.enum(["sight", "deferred", "acceptance", "negotiation", "mixed", "unknown"]),
  deferredDays: wNum(),
  previouslyDrawnAmount: wNum(),
  requiredDocuments: z.array(
    z.object({
      docType: DocTypeEnum,
      description: z.string().describe("verbatim wording of the requirement"),
      originals: wNum(),
      copies: wNum(),
      issuer: wStr(),
      mustReference: z.array(z.enum(["invoice_number", "lc_number", "contract_number"])),
      mustBeSigned: wYesNo(),
      page: wNum("1-based page"),
    }),
  ),
  additionalConditions: z.array(
    z.object({
      text: z.string().describe("verbatim"),
      kind: z.enum(["presentation", "documents", "goods", "transport", "payment", "charges", "other"]),
      page: wNum("1-based page"),
    }),
  ),
  charges: wStr(),
  evidence: z.array(z.object({ field: z.string(), quote: z.string(), page: wNum("1-based page") })),
  unreadable: z.array(z.string().describe("name of a field whose text exists but cannot be read reliably")),
});
export type LcWire = z.infer<typeof LcWireSchema>;

type Qualifier = (typeof QUALIFIERS)[number];
type ShipFlagValue = (typeof SHIP_FLAGS)[number];
interface PartyAi { name: string | null; address: string | null; country: string | null }
interface ToleranceAi { plus: number; minus: number }

/** The LC as the rest of the code sees it (absent → null). */
export interface LcAi {
  lcNumber: string | null; formOfCredit: string | null; issueDate: string | null; applicableRules: string | null;
  issuingBank: string | null; advisingBank: string | null; nominatedBank: string | null;
  exporterBankRole: LcWire["exporterBankRole"];
  applicant: PartyAi; beneficiary: PartyAi;
  currency: string | null; amount: number | null; amountQualifier: Qualifier | null; amountTolerancePct: ToleranceAi | null;
  goodsDescription: string | null; quantity: number | null; quantityUnit: string | null; quantityQualifier: Qualifier | null;
  quantityTolerancePct: ToleranceAi | null; unitPrice: number | null; incoterms: string | null;
  partialShipments: ShipFlagValue | null; transhipment: ShipFlagValue | null; transportMode: (typeof TRANSPORT_MODES)[number] | null;
  placeOfReceipt: string | null; portOfLoading: string | null; portOfDischarge: string | null; placeOfDelivery: string | null;
  latestShipmentDate: string | null; presentationPeriodDays: number | null; expiryDate: string | null; expiryPlace: string | null;
  paymentTerms: LcWire["paymentTerms"]; deferredDays: number | null; previouslyDrawnAmount: number | null;
  requiredDocuments: Array<{
    docType: string; description: string; originals: number | null; copies: number | null; issuer: string | null;
    mustReference: Array<"invoice_number" | "lc_number" | "contract_number">; mustBeSigned: boolean | null; page: number | null;
  }>;
  additionalConditions: Array<{ text: string; kind: LcWire["additionalConditions"][number]["kind"]; page: number | null }>;
  charges: string | null;
  evidence: Array<{ field: string; quote: string; page: number | null }>;
  unreadable: string[];
}

/* sentinel → null */
export const fromText = (v: string | null | undefined): string | null => (v == null || v.trim() === "" ? null : v.trim());
export const fromNum = (v: number | null | undefined): number | null => (v == null || !Number.isFinite(v) || v < 0 ? null : v);
const fromEnum = <T extends string>(v: T | "none" | null | undefined): T | null => (v == null || v === "none" ? null : (v as T));
const fromYesNo = (v: "yes" | "no" | "not_stated"): boolean | null => (v === "yes" ? true : v === "no" ? false : null);
const fromTolerance = (v: ToleranceAi | null | undefined): ToleranceAi | null =>
  v == null || !(v.plus >= 0) || !(v.minus >= 0) ? null : { plus: v.plus, minus: v.minus };
const fromParty = (p: { name: string; address: string; country: string }): PartyAi => ({
  name: fromText(p.name), address: fromText(p.address), country: fromText(p.country),
});

export function lcWireToAi(w: LcWire): LcAi {
  return {
    lcNumber: fromText(w.lcNumber),
    formOfCredit: fromText(w.formOfCredit),
    issueDate: fromText(w.issueDate),
    applicableRules: fromText(w.applicableRules),
    issuingBank: fromText(w.issuingBank),
    advisingBank: fromText(w.advisingBank),
    nominatedBank: fromText(w.nominatedBank),
    exporterBankRole: w.exporterBankRole,
    applicant: fromParty(w.applicant),
    beneficiary: fromParty(w.beneficiary),
    currency: fromText(w.currency),
    amount: fromNum(w.amount),
    amountQualifier: fromEnum<Qualifier>(w.amountQualifier),
    amountTolerancePct: fromTolerance(w.amountTolerancePct),
    goodsDescription: fromText(w.goodsDescription),
    quantity: fromNum(w.quantity),
    quantityUnit: fromText(w.quantityUnit),
    quantityQualifier: fromEnum<Qualifier>(w.quantityQualifier),
    quantityTolerancePct: fromTolerance(w.quantityTolerancePct),
    unitPrice: fromNum(w.unitPrice),
    incoterms: fromText(w.incoterms),
    partialShipments: fromEnum<ShipFlagValue>(w.partialShipments),
    transhipment: fromEnum<ShipFlagValue>(w.transhipment),
    transportMode: fromEnum<(typeof TRANSPORT_MODES)[number]>(w.transportMode),
    placeOfReceipt: fromText(w.placeOfReceipt),
    portOfLoading: fromText(w.portOfLoading),
    portOfDischarge: fromText(w.portOfDischarge),
    placeOfDelivery: fromText(w.placeOfDelivery),
    latestShipmentDate: fromText(w.latestShipmentDate),
    presentationPeriodDays: fromNum(w.presentationPeriodDays),
    expiryDate: fromText(w.expiryDate),
    expiryPlace: fromText(w.expiryPlace),
    paymentTerms: w.paymentTerms,
    deferredDays: fromNum(w.deferredDays),
    previouslyDrawnAmount: fromNum(w.previouslyDrawnAmount),
    requiredDocuments: w.requiredDocuments.map((d) => ({
      docType: d.docType,
      description: d.description,
      originals: fromNum(d.originals),
      copies: fromNum(d.copies),
      issuer: fromText(d.issuer),
      mustReference: d.mustReference,
      mustBeSigned: fromYesNo(d.mustBeSigned),
      page: fromNum(d.page),
    })),
    additionalConditions: w.additionalConditions.map((c) => ({ text: c.text, kind: c.kind, page: fromNum(c.page) })),
    charges: fromText(w.charges),
    evidence: w.evidence.map((e) => ({ field: e.field, quote: e.quote, page: fromNum(e.page) })),
    unreadable: w.unreadable,
  };
}

const UNCHANGED_TEXT = 'empty string "" if the amendment does not change it';
const UNCHANGED_NUM = "-1 if the amendment does not change it";
const cStr = (d?: string) => z.string().describe(d ? `${d}; ${UNCHANGED_TEXT}` : UNCHANGED_TEXT);
const cNum = () => z.number().describe(UNCHANGED_NUM);
const cShip = () => z.enum(["allowed", "prohibited", "unchanged"]);

export const AmendmentWireSchema = z.object({
  number: wNum("amendment sequence number"),
  date: wDate(),
  lcNumber: wStr(),
  text: z.string().describe("verbatim narrative of the amendment (max ~1500 chars)"),
  changes: z.object({
    latestShipmentDate: cStr("YYYY-MM-DD"),
    expiryDate: cStr("YYYY-MM-DD"),
    expiryPlace: cStr(),
    amount: cNum(),
    currency: cStr("ISO 4217 code"),
    quantity: cNum(),
    unitPrice: cNum(),
    presentationPeriodDays: cNum(),
    goodsDescription: cStr(),
    incoterms: cStr(),
    placeOfReceipt: cStr(),
    placeOfDelivery: cStr(),
    portOfLoading: cStr(),
    portOfDischarge: cStr(),
    partialShipments: cShip(),
    transhipment: cShip(),
  }),
});
export type AmendmentWire = z.infer<typeof AmendmentWireSchema>;

type AmendmentChangeKey = keyof AmendmentWire["changes"];
export interface AmendmentAi {
  number: number | null;
  date: string | null;
  lcNumber: string | null;
  text: string;
  /** only the values the amendment changes; unchanged keys are null */
  changes: { [K in AmendmentChangeKey]: AmendmentWire["changes"][K] extends number ? number | null : K extends "partialShipments" | "transhipment" ? ShipFlagValue | null : string | null };
}

export function amendmentWireToAi(w: AmendmentWire): AmendmentAi {
  const c = w.changes;
  const ship = (v: "allowed" | "prohibited" | "unchanged") => (v === "unchanged" ? null : v);
  return {
    number: fromNum(w.number),
    date: fromText(w.date),
    lcNumber: fromText(w.lcNumber),
    text: w.text,
    changes: {
      latestShipmentDate: fromText(c.latestShipmentDate),
      expiryDate: fromText(c.expiryDate),
      expiryPlace: fromText(c.expiryPlace),
      amount: fromNum(c.amount),
      currency: fromText(c.currency),
      quantity: fromNum(c.quantity),
      unitPrice: fromNum(c.unitPrice),
      presentationPeriodDays: fromNum(c.presentationPeriodDays),
      goodsDescription: fromText(c.goodsDescription),
      incoterms: fromText(c.incoterms),
      placeOfReceipt: fromText(c.placeOfReceipt),
      placeOfDelivery: fromText(c.placeOfDelivery),
      portOfLoading: fromText(c.portOfLoading),
      portOfDischarge: fromText(c.portOfDischarge),
      partialShipments: ship(c.partialShipments),
      transhipment: ship(c.transhipment),
    },
  };
}

export function factsSchema(fields: FieldKey[]) {
  return z.object({
    label: str().describe("document number as printed"),
    issuer: str(),
    facts: z.array(
      z.object({
        field: z.enum(fields as [string, ...string[]]),
        itemKey: str().describe('row number "1","2"… for item.* fields; null for header fields'),
        status: z.enum(["found", "unreadable", "missing"]),
        rawText: str().describe("value exactly as printed"),
        textValue: str(),
        numberValue: num(),
        boolValue: z.boolean().nullable(),
        dateIso: str().describe("YYYY-MM-DD only when unambiguous"),
        unit: str(),
        quote: str().describe("short verbatim line containing the value"),
        page: num(),
      }),
    ),
  });
}
export type FactsAi = z.infer<ReturnType<typeof factsSchema>>;

export const SummarySchema = z.object({
  headline: z.string(),
  pros: z.array(z.string()),
  cons: z.array(
    z.object({
      ids: z.array(z.string().describe("id of an open finding from <findings>")),
      text: z.string(),
    }),
  ),
  recommendations: z.array(z.string()),
});

export const RoadmapSchema = z.object({
  tasks: z.array(
    z.object({
      kind: z.enum(["lc_review", "amendment", "production", "certificate", "transport_booking", "document_prep", "transport_doc", "precheck", "custom"]),
      title: z.string(),
      description: z.string(),
      dueDate: str().describe("YYYY-MM-DD"),
      responsible: z.enum(["warehouse", "accountant", "logistics", "manager", "bank", "specialist", "issuer"]).nullable(),
      docType: DocTypeEnum.nullable(),
      basisQuote: str().describe("verbatim LC wording this task is based on"),
    }),
  ),
});

export const DraftNotesSchema = z.object({
  notes: z.array(z.string()),
});
