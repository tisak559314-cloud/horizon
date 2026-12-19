import { z } from "zod";
import { isPlausibleIso, MAX_DATE_YEAR, MIN_DATE_YEAR } from "@/lib/engine/dates";
import type { LcTerms } from "@/lib/types";

export const LangZ = z.enum(["ru", "uz", "en"]);
export const DocTypeZ = z.enum([
  "LC", "LC_AMENDMENT", "INVOICE", "PACKING_LIST", "CMR", "CERT_ORIGIN", "BILL_OF_LADING", "AIR_WAYBILL", "INSURANCE", "INSPECTION", "OTHER",
]);
export const TransportZ = z.enum(["road", "sea", "air", "rail", "multimodal"]);
export const BankRoleZ = z.enum(["advising", "confirming", "nominated", "negotiating", "paying", "issuing", "unknown"]);
/** A real calendar date "YYYY-MM-DD" with a year in 2000…2100 (rejects 2026-02-31, 2026-12-32, 9999-99-99, 0000-00-00). */
export const DateZ = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "ожидается дата YYYY-MM-DD")
  .refine((s) => isPlausibleIso(s), `такой даты нет (год ${MIN_DATE_YEAR}–${MAX_DATE_YEAR})`);
export const TaskStatusZ = z.enum(["todo", "in_progress", "done", "blocked"]);
export const ResponsibleZ = z.enum(["warehouse", "accountant", "logistics", "manager", "bank", "specialist", "issuer"]);
export const KindZ = z.enum([
  "lc_review", "amendment", "production", "certificate", "transport_booking", "document_prep", "shipment",
  "transport_doc", "precheck", "presentation", "expiry", "payment", "repatriation", "custom",
]);
export const FactValueZ = z.union([z.string().max(5000), z.number(), z.boolean(), z.null()]);
export const FactStatusZ = z.enum(["extracted", "confirmed", "unreadable", "missing"]);
export const FieldZ = z.string().min(1).max(64).regex(/^(item\.)?[a-z_]+$/);

export const RegisterZ = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  password: z.string().min(8, "минимум 8 символов").max(200),
  name: z.string().trim().min(1).max(120),
  orgName: z.string().trim().min(1).max(200),
});

export const LoginZ = z.object({ email: z.string().trim().toLowerCase().max(200), password: z.string().max(200) });

export const DealCreateZ = z.object({
  title: z.string().trim().max(200).optional().nullable(),
  mode: z.enum(["roadmap", "check"]),
  reportLanguage: LangZ.optional(),
  transportMode: TransportZ.optional(),
  bankName: z.string().trim().max(200).optional().nullable(),
  bankRole: BankRoleZ.optional(),
});

export const DealPatchZ = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  reportLanguage: LangZ.optional(),
  transportMode: TransportZ.optional(),
  bankName: z.string().trim().max(200).nullable().optional(),
  bankRole: BankRoleZ.optional(),
  plannedShipmentDate: DateZ.nullable().optional(),
  plannedPresentationDate: DateZ.nullable().optional(),
});

export const FactPatchZ = z.object({
  value: FactValueZ,
  rawText: z.string().max(2000).nullable().optional(),
  status: FactStatusZ.optional(),
  note: z.string().max(1000).nullable().optional(),
});

export const FactCreateZ = z.object({
  field: FieldZ,
  itemKey: z.string().max(20).nullable().optional(),
  rawText: z.string().max(2000),
  value: FactValueZ,
  valueType: z.enum(["number", "money", "date", "text", "boolean", "weight", "quantity"]),
  unit: z.string().max(20).nullable().optional(),
});

export const AmendmentCreateZ = z.object({
  text: z.string().trim().min(1).max(20000),
  date: DateZ.nullable().optional(),
  changes: z.record(z.string(), z.unknown()).default({}),
});

export const AmendmentPatchZ = z.object({ status: z.enum(["pending", "accepted", "rejected"]) });

export const TaskPatchZ = z.object({
  status: TaskStatusZ.optional(),
  dueDate: DateZ.nullable().optional(),
  title: z.string().trim().min(1).max(200).optional(),
  responsible: ResponsibleZ.nullable().optional(),
});

export const TaskCreateZ = z.object({
  title: z.string().trim().min(1).max(200),
  dueDate: DateZ.nullable(),
  kind: KindZ.optional(),
  responsible: ResponsibleZ.nullable().optional(),
  description: z.string().max(2000).nullable().optional(),
});

const PackageZ = z.object({
  description: z.string().max(500).nullable().optional(),
  // a row of 0 cartons or 0 pieces is not a packing line (the builder blocks it as well)
  cartons: z.number().positive(),
  pcsPerCarton: z.number().positive(),
  netWeightKg: z.number().nonnegative().nullable().optional(),
  grossWeightKg: z.number().nonnegative().nullable().optional(),
});

export const DraftCreateZ = z
  .object({
    docType: z.enum(["INVOICE", "PACKING_LIST", "CERT_ORIGIN_APPLICATION", "CMR_INSTRUCTIONS", "COVER_LETTER"]),
    input: z
      .object({
        docNumber: z.string().max(100).nullable().optional(),
        docDate: DateZ.nullable().optional(),
        invoiceNumber: z.string().max(100).nullable().optional(),
        packages: z.array(PackageZ).max(200).optional(),
        quantity: z.number().nonnegative().nullable().optional(),
        unitPrice: z.number().nonnegative().nullable().optional(),
        netWeightKg: z.number().nonnegative().nullable().optional(),
        grossWeightKg: z.number().nonnegative().nullable().optional(),
        shipmentDate: DateZ.nullable().optional(),
        vehicleNumber: z.string().max(100).nullable().optional(),
        carrierName: z.string().max(200).nullable().optional(),
        marks: z.string().max(1000).nullable().optional(),
        notes: z.string().max(4000).nullable().optional(),
      })
      .default({}),
  })
  .superRefine((v, ctx) => {
    // An invoice line of 0 pieces or at price 0 is not a document a bank accepts (same rule as the builder form).
    if (v.docType !== "INVOICE") return;
    for (const key of ["quantity", "unitPrice"] as const) {
      const n = v.input[key];
      if (n !== null && n !== undefined && n <= 0) ctx.addIssue({ code: "custom", path: ["input", key], message: "должно быть больше нуля" });
    }
  });

export const ChatZ = z.object({
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().min(1).max(8000) }))
    .min(1)
    .max(40),
});

export const SettingsPatchZ = z.object({
  lang: LangZ.optional(),
  reminderDays: z.array(z.number().int().min(0).max(365)).max(12).optional(),
  channels: z.object({ inapp: z.boolean().optional(), push: z.boolean().optional(), telegram: z.boolean().optional() }).optional(),
  telegramChatId: z.string().trim().max(64).regex(/^-?[0-9A-Za-z_@]*$/, "некорректный chat id").nullable().optional(),
});

/**
 * Push services browsers actually use. Anything else (http, loopback, internal hosts, arbitrary sites) is refused:
 * the server POSTs to this URL on every reminder, so an open list would be a blind SSRF.
 */
const PUSH_HOSTS_EXACT = new Set(["fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com"]);
const PUSH_HOST_SUFFIXES = [".push.services.mozilla.com", ".push.apple.com", ".notify.windows.com"];

export function isAllowedPushEndpoint(endpoint: string): boolean {
  let u: URL;
  try {
    u = new URL(endpoint);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" || u.username || u.password || (u.port && u.port !== "443")) return false;
  const host = u.hostname.toLowerCase();
  return PUSH_HOSTS_EXACT.has(host) || PUSH_HOST_SUFFIXES.some((s) => host.endsWith(s) && host.length > s.length);
}

/** base64url (padding optional) that decodes to exactly `bytes` bytes. */
function b64urlOfLength(bytes: number) {
  return z
    .string()
    .max(200)
    .regex(/^[A-Za-z0-9_-]+={0,2}$/, "ожидается base64url")
    .refine((s) => Buffer.from(s.replace(/=+$/, ""), "base64url").length === bytes, `ожидается ключ длиной ${bytes} байт`);
}

export const PushSubscribeZ = z.object({
  subscription: z.object({
    endpoint: z.string().url().max(2000).refine(isAllowedPushEndpoint, "неизвестный push-сервис"),
    keys: z.object({
      // uncompressed P-256 public key (65 bytes, starts with 0x04) and the 16-byte auth secret (RFC 8291)
      p256dh: b64urlOfLength(65).refine((s) => Buffer.from(s.replace(/=+$/, ""), "base64url")[0] === 0x04, "ожидается несжатый ключ P-256"),
      auth: b64urlOfLength(16),
    }),
  }),
});

export const PushUnsubscribeZ = z.object({ endpoint: z.string().max(2000) });

export const ReadZ = z.object({ ids: z.array(z.string().max(100)).max(500).optional(), all: z.boolean().optional() });

/* ───────────── LC terms (manual edit) ───────────── */

export function emptyTerms(): LcTerms {
  return {
    lcNumber: null, formOfCredit: null, issueDate: null, applicableRules: null, issuingBank: null, advisingBank: null,
    nominatedBank: null, exporterBankRole: "unknown",
    applicant: { name: null, address: null, country: null },
    beneficiary: { name: null, address: null, country: null },
    currency: null, amount: null, amountQualifier: null, amountTolerancePct: null, goodsDescription: null, quantity: null,
    quantityUnit: null, quantityQualifier: null, quantityTolerancePct: null, unitPrice: null, incoterms: null,
    partialShipments: null, transhipment: null, transportMode: null, placeOfReceipt: null, portOfLoading: null,
    portOfDischarge: null, placeOfDelivery: null, latestShipmentDate: null, presentationPeriodDays: null, expiryDate: null,
    expiryPlace: null, paymentTerms: "unknown", deferredDays: null, previouslyDrawnAmount: null, requiredDocuments: [],
    additionalConditions: [], charges: null, sources: {},
  };
}

const PartyZ = z.object({ name: z.string().nullable(), address: z.string().nullable(), country: z.string().nullable() }).partial();
const TolZ = z.object({ plus: z.number(), minus: z.number() }).nullable();

/** Lenient validation of user-edited terms: typed checks on the fields the engine computes with; unknown keys dropped. */
export const TermsZ = z
  .object({
    lcNumber: z.string().max(100).nullable(),
    formOfCredit: z.string().max(200).nullable(),
    issueDate: DateZ.nullable(),
    applicableRules: z.string().max(200).nullable(),
    issuingBank: z.string().max(500).nullable(),
    advisingBank: z.string().max(500).nullable(),
    nominatedBank: z.string().max(500).nullable(),
    exporterBankRole: BankRoleZ,
    applicant: PartyZ,
    beneficiary: PartyZ,
    currency: z.string().max(10).nullable(),
    amount: z.number().nonnegative().nullable(),
    amountQualifier: z.enum(["exact", "about", "maximum", "minimum"]).nullable(),
    amountTolerancePct: TolZ,
    goodsDescription: z.string().max(5000).nullable(),
    quantity: z.number().nonnegative().nullable(),
    quantityUnit: z.string().max(20).nullable(),
    quantityQualifier: z.enum(["exact", "about", "maximum", "minimum"]).nullable(),
    quantityTolerancePct: TolZ,
    unitPrice: z.number().nonnegative().nullable(),
    incoterms: z.string().max(200).nullable(),
    partialShipments: z.enum(["allowed", "prohibited"]).nullable(),
    transhipment: z.enum(["allowed", "prohibited"]).nullable(),
    transportMode: TransportZ.nullable(),
    placeOfReceipt: z.string().max(500).nullable(),
    portOfLoading: z.string().max(500).nullable(),
    portOfDischarge: z.string().max(500).nullable(),
    placeOfDelivery: z.string().max(500).nullable(),
    latestShipmentDate: DateZ.nullable(),
    presentationPeriodDays: z.number().int().min(0).max(365).nullable(),
    expiryDate: DateZ.nullable(),
    expiryPlace: z.string().max(500).nullable(),
    paymentTerms: z.enum(["sight", "deferred", "acceptance", "negotiation", "mixed", "unknown"]),
    deferredDays: z.number().int().min(0).nullable(),
    previouslyDrawnAmount: z.number().nonnegative().nullable(),
    requiredDocuments: z.array(z.record(z.string(), z.unknown())).max(50),
    additionalConditions: z.array(z.record(z.string(), z.unknown())).max(100),
    charges: z.string().max(2000).nullable(),
    sources: z.record(z.string(), z.unknown()),
  })
  .partial();

export function normalizeTerms(input: z.infer<typeof TermsZ>): LcTerms {
  const base = emptyTerms();
  const t = { ...base, ...input } as LcTerms;
  t.applicant = { ...base.applicant, ...(input.applicant ?? {}) } as LcTerms["applicant"];
  t.beneficiary = { ...base.beneficiary, ...(input.beneficiary ?? {}) } as LcTerms["beneficiary"];
  t.requiredDocuments = (input.requiredDocuments ?? []).map((r, i) => {
    const docType = DocTypeZ.safeParse(r.docType).success ? (r.docType as LcTerms["requiredDocuments"][number]["docType"]) : "OTHER";
    return {
      id: typeof r.id === "string" && r.id ? r.id : `rd${i + 1}`,
      docType,
      description: typeof r.description === "string" ? r.description.slice(0, 2000) : "",
      originals: typeof r.originals === "number" ? r.originals : null,
      copies: typeof r.copies === "number" ? r.copies : null,
      issuer: typeof r.issuer === "string" ? r.issuer : null,
      mustReference: Array.isArray(r.mustReference)
        ? (r.mustReference.filter((x) => ["invoice_number", "lc_number", "contract_number"].includes(x as string)) as LcTerms["requiredDocuments"][number]["mustReference"])
        : [],
      mustBeSigned: typeof r.mustBeSigned === "boolean" ? r.mustBeSigned : null,
      page: typeof r.page === "number" ? r.page : null,
      quote: typeof r.quote === "string" ? r.quote : null,
    };
  });
  const kinds = ["presentation", "documents", "goods", "transport", "payment", "charges", "other"];
  t.additionalConditions = (input.additionalConditions ?? []).map((c, i) => ({
    id: typeof c.id === "string" && c.id ? c.id : `c${i + 1}`,
    text: typeof c.text === "string" ? c.text.slice(0, 2000) : "",
    kind: (kinds.includes(c.kind as string) ? c.kind : "other") as LcTerms["additionalConditions"][number]["kind"],
    page: typeof c.page === "number" ? c.page : null,
  }));
  t.sources = (input.sources ?? {}) as LcTerms["sources"];
  return t;
}
