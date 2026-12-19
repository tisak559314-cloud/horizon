/** Zod schemas for Claude structured outputs (kept flat: nullable scalars, enums, arrays — no records). */
import { z } from "zod";
import type { FieldKey } from "@/lib/types";
import { DOC_TYPE_LIST } from "./util";

const str = () => z.string().nullable();
const num = () => z.number().nullable();

export const DocTypeEnum = z.enum(DOC_TYPE_LIST as [string, ...string[]]);
const QualifierEnum = z.enum(["exact", "about", "maximum", "minimum"]).nullable();
const Tolerance = z.object({ plus: z.number(), minus: z.number() }).nullable();
const Party = z.object({ name: str(), address: str(), country: str() });
const ShipFlag = z.enum(["allowed", "prohibited"]).nullable();

export const ClassifySchema = z.object({
  docType: DocTypeEnum,
  reason: z.string(),
});

export const LcSchema = z.object({
  lcNumber: str(),
  formOfCredit: str(),
  issueDate: str().describe("YYYY-MM-DD or null"),
  applicableRules: str(),
  issuingBank: str(),
  advisingBank: str(),
  nominatedBank: str(),
  exporterBankRole: z.enum(["advising", "confirming", "nominated", "negotiating", "paying", "issuing", "unknown"]),
  applicant: Party,
  beneficiary: Party,
  currency: str().describe("ISO 4217 code"),
  amount: num(),
  amountQualifier: QualifierEnum,
  amountTolerancePct: Tolerance,
  goodsDescription: str().describe("verbatim main goods line of the LC"),
  quantity: num(),
  quantityUnit: str(),
  quantityQualifier: QualifierEnum,
  quantityTolerancePct: Tolerance,
  unitPrice: num(),
  incoterms: str().describe('e.g. "DAP BERLIN"'),
  partialShipments: ShipFlag,
  transhipment: ShipFlag,
  transportMode: z.enum(["road", "sea", "air", "rail", "multimodal"]).nullable(),
  placeOfReceipt: str(),
  portOfLoading: str(),
  portOfDischarge: str(),
  placeOfDelivery: str(),
  latestShipmentDate: str().describe("YYYY-MM-DD or null"),
  presentationPeriodDays: num(),
  expiryDate: str().describe("YYYY-MM-DD or null"),
  expiryPlace: str(),
  paymentTerms: z.enum(["sight", "deferred", "acceptance", "negotiation", "mixed", "unknown"]),
  deferredDays: num(),
  previouslyDrawnAmount: num(),
  requiredDocuments: z.array(
    z.object({
      docType: DocTypeEnum,
      description: z.string().describe("verbatim wording of the requirement"),
      originals: num(),
      copies: num(),
      issuer: str(),
      mustReference: z.array(z.enum(["invoice_number", "lc_number", "contract_number"])),
      mustBeSigned: z.boolean().nullable(),
      page: num(),
    }),
  ),
  additionalConditions: z.array(
    z.object({
      text: z.string().describe("verbatim"),
      kind: z.enum(["presentation", "documents", "goods", "transport", "payment", "charges", "other"]),
      page: num(),
    }),
  ),
  charges: str(),
  evidence: z.array(z.object({ field: z.string(), quote: z.string(), page: num() })),
  unreadable: z.array(z.string()).describe("names of fields whose text exists but cannot be read reliably"),
});
export type LcAi = z.infer<typeof LcSchema>;

export const AmendmentSchema = z.object({
  number: num(),
  date: str().describe("YYYY-MM-DD or null"),
  lcNumber: str(),
  text: z.string().describe("verbatim narrative of the amendment (max ~1500 chars)"),
  changes: z.object({
    latestShipmentDate: str(),
    expiryDate: str(),
    expiryPlace: str(),
    amount: num(),
    currency: str(),
    quantity: num(),
    unitPrice: num(),
    presentationPeriodDays: num(),
    goodsDescription: str(),
    incoterms: str(),
    placeOfReceipt: str(),
    placeOfDelivery: str(),
    portOfLoading: str(),
    portOfDischarge: str(),
    partialShipments: ShipFlag,
    transhipment: ShipFlag,
  }),
});
export type AmendmentAi = z.infer<typeof AmendmentSchema>;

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
  cons: z.array(z.string()),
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
