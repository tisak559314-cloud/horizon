/**
 * Reference deal LC-2026-001 (fictional, from the spec p.5–6). Shared by tests, AI samples and demo seeding.
 * Clean set: PL-01 1 000 CTN × 100 PCS. Scenario: PL-01 v1 with 99 PCS/CTN, corrected by PL-01 v2.
 */
import type { CheckInput, DocInput } from "../engine/context";
import type {
  Deal, DocType, Fact, FactStatus, FactValueType, FieldKey, LcAmendment, LcTerms, RequiredDocument,
} from "../types";

export const LC_NUMBER = "LC-2026-001";
export const INVOICE_NUMBER = "INV-045";

export const REFERENCE_DEAL: Pick<Deal, "transportMode" | "bankRole" | "plannedPresentationDate" | "plannedShipmentDate" | "reportLanguage"> = {
  transportMode: "road",
  bankRole: "nominated",
  plannedPresentationDate: "2026-11-20",
  plannedShipmentDate: "2026-11-18",
  reportLanguage: "ru",
};

export const REFERENCE_REQUIRED_DOCUMENTS: RequiredDocument[] = [
  {
    id: "rd1",
    docType: "INVOICE",
    description: "Signed commercial invoice in 3 originals indicating LC number LC-2026-001",
    originals: 3,
    copies: null,
    issuer: null,
    mustReference: ["lc_number"],
    mustBeSigned: true,
    page: 2,
    quote: "+SIGNED COMMERCIAL INVOICE IN 3 ORIGINALS INDICATING LC NUMBER LC-2026-001",
  },
  {
    id: "rd2",
    docType: "PACKING_LIST",
    description: "Packing list in 2 originals",
    originals: 2,
    copies: null,
    issuer: null,
    mustReference: [],
    mustBeSigned: null,
    page: 2,
    quote: "+PACKING LIST IN 2 ORIGINALS",
  },
  {
    id: "rd3",
    docType: "CMR",
    description: "Original CMR (copy for sender) signed and stamped by the carrier, consigned to Berlin Fashion GmbH",
    originals: 1,
    copies: null,
    issuer: null,
    mustReference: [],
    mustBeSigned: null,
    page: 2,
    quote: "+ORIGINAL CMR (COPY FOR SENDER) SIGNED AND STAMPED BY THE CARRIER, CONSIGNED TO BERLIN FASHION GMBH",
  },
  {
    id: "rd4",
    docType: "CERT_ORIGIN",
    description: "Certificate of origin issued by the Chamber of Commerce and Industry of Uzbekistan indicating invoice number INV-045",
    originals: 1,
    copies: null,
    issuer: "Chamber of Commerce and Industry of Uzbekistan",
    mustReference: ["invoice_number"],
    mustBeSigned: null,
    page: 2,
    quote: "+CERTIFICATE OF ORIGIN ISSUED BY THE CHAMBER OF COMMERCE AND INDUSTRY OF UZBEKISTAN INDICATING INVOICE NUMBER INV-045",
  },
];

export function referenceTerms(): LcTerms {
  return {
    lcNumber: LC_NUMBER,
    formOfCredit: "IRREVOCABLE",
    issueDate: "2026-11-02",
    applicableRules: "UCP LATEST VERSION",
    issuingBank: "Berliner Handelsbank AG, Berlin",
    advisingBank: "KDB Bank Uzbekistan, Tashkent",
    nominatedBank: "KDB Bank Uzbekistan, Tashkent",
    exporterBankRole: "nominated",
    applicant: { name: "Berlin Fashion GmbH", address: "Friedrichstrasse 100, 10117 Berlin, Germany", country: "Germany" },
    beneficiary: { name: "Azam Textile LLC", address: "12 Bunyodkor Avenue, Chilanzar, Tashkent, Uzbekistan", country: "Uzbekistan" },
    currency: "USD",
    amount: 500000,
    amountQualifier: null,
    amountTolerancePct: null,
    goodsDescription: "100% COTTON T-SHIRTS",
    quantity: 100000,
    quantityUnit: "PCS",
    quantityQualifier: "exact",
    quantityTolerancePct: null,
    unitPrice: 5,
    incoterms: "DAP BERLIN",
    partialShipments: "prohibited",
    transhipment: "prohibited",
    transportMode: "road",
    placeOfReceipt: "TASHKENT, UZBEKISTAN",
    portOfLoading: null,
    portOfDischarge: null,
    placeOfDelivery: "BERLIN, GERMANY",
    latestShipmentDate: "2026-11-20",
    presentationPeriodDays: 10,
    expiryDate: "2026-12-04",
    expiryPlace: "TASHKENT",
    paymentTerms: "sight",
    deferredDays: null,
    previouslyDrawnAmount: null,
    requiredDocuments: REFERENCE_REQUIRED_DOCUMENTS.map((d) => ({ ...d, mustReference: [...d.mustReference] })),
    additionalConditions: [
      {
        id: "c1",
        text: "DOCUMENTS TO BE PRESENTED WITHIN 10 DAYS AFTER THE DATE OF SHIPMENT BUT WITHIN THE VALIDITY OF THE CREDIT",
        kind: "presentation",
        page: 2,
      },
    ],
    charges: "ALL BANKING CHARGES OUTSIDE GERMANY ARE FOR BENEFICIARY'S ACCOUNT",
    sources: {
      lcNumber: { quote: ":20: DOCUMENTARY CREDIT NUMBER LC-2026-001", page: 1, confidence: 1 },
      issueDate: { quote: ":31C: DATE OF ISSUE 261102", page: 1, confidence: 1 },
      amount: { quote: ":32B: CURRENCY CODE, AMOUNT USD 500000,00", page: 1, confidence: 1 },
      currency: { quote: ":32B: CURRENCY CODE, AMOUNT USD 500000,00", page: 1, confidence: 1 },
      expiryDate: { quote: ":31D: DATE AND PLACE OF EXPIRY 261204 TASHKENT", page: 1, confidence: 1 },
      applicant: { quote: ":50: APPLICANT BERLIN FASHION GMBH, FRIEDRICHSTRASSE 100, 10117 BERLIN, GERMANY", page: 1, confidence: 1 },
      beneficiary: { quote: ":59: BENEFICIARY AZAM TEXTILE LLC, 12 BUNYODKOR AVENUE, CHILANZAR, TASHKENT, UZBEKISTAN", page: 1, confidence: 1 },
      partialShipments: { quote: ":43P: PARTIAL SHIPMENTS PROHIBITED", page: 1, confidence: 1 },
      transhipment: { quote: ":43T: TRANSHIPMENT PROHIBITED", page: 1, confidence: 1 },
      placeOfReceipt: { quote: ":44A: PLACE OF TAKING IN CHARGE TASHKENT, UZBEKISTAN", page: 1, confidence: 1 },
      placeOfDelivery: { quote: ":44B: PLACE OF FINAL DESTINATION BERLIN, GERMANY", page: 1, confidence: 1 },
      latestShipmentDate: { quote: ":44C: LATEST DATE OF SHIPMENT 261120", page: 1, confidence: 1 },
      goodsDescription: { quote: ":45A: 100% COTTON T-SHIRTS, EXACTLY 100000 PCS AT USD 5.00 PER PCS, DAP BERLIN", page: 2, confidence: 1 },
      quantity: { quote: ":45A: EXACTLY 100000 PCS", page: 2, confidence: 1 },
      unitPrice: { quote: ":45A: USD 5.00 PER PCS", page: 2, confidence: 1 },
      requiredDocuments: { quote: ":46A: DOCUMENTS REQUIRED", page: 2, confidence: 1 },
      presentationPeriodDays: {
        quote: ":48: DOCUMENTS TO BE PRESENTED WITHIN 10 DAYS AFTER THE DATE OF SHIPMENT BUT WITHIN THE VALIDITY OF THE CREDIT",
        page: 2,
        confidence: 1,
      },
    },
  };
}

/* ───────────── fact builders ───────────── */

export interface FactOpts {
  itemKey?: string | null;
  valueType?: FactValueType;
  rawText?: string | null;
  unit?: string | null;
  page?: number | null;
  quote?: string | null;
  status?: FactStatus;
  source?: Fact["source"];
  confidence?: number | null;
}

function inferType(field: FieldKey, value: Fact["value"]): FactValueType {
  if (typeof value === "boolean") return "boolean";
  if (/weight/.test(field)) return "weight";
  if (/amount|price/.test(field)) return "money";
  if (/quantity|cartons|pcs_per|packages/.test(field)) return "quantity";
  if (/date/.test(field)) return "date";
  return "text";
}

export function makeFact(versionId: string, field: FieldKey, value: Fact["value"], o: FactOpts = {}): Fact {
  const itemKey = o.itemKey ?? null;
  return {
    id: `${versionId}:${field}${itemKey ? `:${itemKey}` : ""}`,
    documentVersionId: versionId,
    field,
    itemKey,
    valueType: o.valueType ?? inferType(field, value),
    rawText: o.rawText !== undefined ? o.rawText : value == null ? null : String(value),
    value,
    unit: o.unit ?? null,
    page: o.page ?? 1,
    bbox: null,
    quote: o.quote ?? null,
    confidence: o.confidence ?? 1,
    status: o.status ?? "confirmed",
    source: o.source ?? "seed",
    confirmedBy: null,
    confirmedAt: null,
    note: null,
  };
}

type Spec = [FieldKey, Fact["value"], FactOpts?];

function doc(docType: DocType, label: string, documentKey: string, version: number, specs: Spec[], page = 1): DocInput {
  const versionId = `dv-${documentKey}-v${version}`;
  return {
    versionId,
    docType,
    label,
    version,
    documentKey,
    facts: specs.map(([f, v, o]) => makeFact(versionId, f, v, { page, ...(o ?? {}) })),
  };
}

export function invoiceDoc(): DocInput {
  return doc("INVOICE", INVOICE_NUMBER, "inv-045", 1, [
    ["doc_number", "INV-045"],
    ["doc_date", "2026-11-17", { rawText: "17.11.2026" }],
    ["seller_name", "Azam Textile LLC"],
    ["seller_address", "12 Bunyodkor Avenue, Chilanzar, Tashkent, Uzbekistan"],
    ["buyer_name", "Berlin Fashion GmbH"],
    ["buyer_address", "Friedrichstrasse 100, 10117 Berlin, Germany"],
    ["lc_number_ref", "LC-2026-001"],
    ["currency", "USD"],
    ["goods_description", "100% cotton T-shirts"],
    ["incoterms", "DAP BERLIN"],
    ["item.description", "100% cotton T-shirts", { itemKey: "1" }],
    ["item.quantity", 100000, { itemKey: "1", rawText: "100 000", unit: "PCS" }],
    ["item.unit", "PCS", { itemKey: "1" }],
    ["item.unit_price", 5, { itemKey: "1", rawText: "5.00", unit: "USD" }],
    ["item.amount", 500000, { itemKey: "1", rawText: "500 000.00", unit: "USD" }],
    ["total_quantity", 100000, { rawText: "100 000 PCS", unit: "PCS" }],
    ["quantity_unit", "PCS"],
    ["unit_price", 5, { rawText: "USD 5.00", unit: "USD" }],
    ["total_amount", 500000, { rawText: "USD 500 000.00", unit: "USD" }],
    ["signed", true, { rawText: "signature" }],
  ]);
}

export function packingListDoc(pcsPerCarton = 100, version = 1): DocInput {
  return doc(
    "PACKING_LIST",
    "PL-01",
    "pl-01",
    version,
    [
      ["doc_number", "PL-01"],
      ["doc_date", "2026-11-17", { rawText: "17.11.2026" }],
      ["invoice_number_ref", "INV-045"],
      ["seller_name", "Azam Textile LLC"],
      ["item.description", "100% cotton T-shirts", { itemKey: "1" }],
      ["item.cartons", 1000, { itemKey: "1", rawText: `1 000 CTN x ${pcsPerCarton} PCS`, unit: "CTN", quote: `1 000 CTN x ${pcsPerCarton} PCS` }],
      ["item.pcs_per_carton", pcsPerCarton, { itemKey: "1", rawText: `1 000 CTN x ${pcsPerCarton} PCS`, unit: "PCS/CTN", quote: `1 000 CTN x ${pcsPerCarton} PCS` }],
      ["total_quantity", 100000, { rawText: "TOTAL 100 000 PCS", unit: "PCS" }],
      ["quantity_unit", "PCS"],
      ["total_packages", 1000, { rawText: "1 000 CTN", unit: "CTN" }],
      ["package_unit", "CTN"],
      ["net_weight", 20000, { rawText: "20 000 kg", unit: "kg" }],
      ["gross_weight", 21000, { rawText: "21 000 kg", unit: "kg" }],
    ],
    3,
  );
}

export function cmrDoc(): DocInput {
  return doc("CMR", "CMR-7781", "cmr-7781", 1, [
    ["doc_number", "CMR-7781"],
    ["doc_date", "2026-11-18", { rawText: "18.11.2026" }],
    ["seller_name", "Azam Textile LLC"],
    ["consignee_name", "Berlin Fashion GmbH"],
    ["place_of_receipt", "Tashkent, Uzbekistan"],
    ["place_of_delivery", "Berlin, Germany"],
    ["shipment_date", "2026-11-18", { rawText: "18.11.2026" }],
    ["total_packages", 1000, { rawText: "1000 cartons", unit: "CTN" }],
    ["gross_weight", 21000, { rawText: "21 000 kg", unit: "kg" }],
    ["carrier_name", "Silk Road Trans LLC"],
    ["vehicle_number", "01 A 777 AA"],
    ["carrier_mark_present", true, { rawText: "carrier stamp" }],
    ["signed", true, { rawText: "signature" }],
  ]);
}

export function certOriginDoc(): DocInput {
  return doc("CERT_ORIGIN", "UZ-CO-2026-0457", "co-0457", 1, [
    ["doc_number", "UZ-CO-2026-0457"],
    ["doc_date", "2026-11-18", { rawText: "18.11.2026" }],
    ["issuer_name", "Chamber of Commerce and Industry of Uzbekistan"],
    ["origin_country", "Uzbekistan"],
    ["goods_description", "Cotton T-shirts"],
    ["invoice_number_ref", "INV-045"],
    ["seller_name", "Azam Textile LLC"],
    ["consignee_name", "Berlin Fashion GmbH"],
    ["total_packages", 1000, { rawText: "1000", unit: "CTN" }],
    ["gross_weight", 21000, { rawText: "21 000 kg", unit: "kg" }],
    ["signed", true, { rawText: "signature" }],
    ["stamp_present", true, { rawText: "stamp" }],
  ]);
}

/** Clean reference set: every rule passes (PL 1 000 CTN × 100 PCS). */
export function referenceDocs(): DocInput[] {
  return [invoiceDoc(), packingListDoc(100, 1), cmrDoc(), certOriginDoc()];
}

/** Spec scenario: PL-01 v1 with 1 000 CTN × 99 PCS, stated total still 100 000. */
export function scenarioPL99(): DocInput[] {
  return [invoiceDoc(), packingListDoc(99, 1), cmrDoc(), certOriginDoc()];
}

/** PL-01 v1 as uploaded in the scenario (99 per carton). */
export function plV1(): DocInput {
  return packingListDoc(99, 1);
}

/** Corrected PL-01 v2 (100 per carton) — same documentKey, closes the rule-10 finding. */
export function plV2(): DocInput {
  return packingListDoc(100, 2);
}

/* ───────────── immutable editing helpers for tests / demos ───────────── */

export function cloneDocs(docs: DocInput[]): DocInput[] {
  return docs.map((d) => ({ ...d, facts: d.facts.map((f) => ({ ...f })) }));
}

/** Return a copy of `docs` where the fact (docType, field, itemKey) is replaced (or added). */
export function setFact(
  docs: DocInput[],
  docType: DocType,
  field: FieldKey,
  value: Fact["value"],
  opts: FactOpts = {},
): DocInput[] {
  const itemKey = opts.itemKey ?? null;
  return cloneDocs(docs).map((d) => {
    if (d.docType !== docType) return d;
    const idx = d.facts.findIndex((f) => f.field === field && f.itemKey === itemKey);
    const prev = idx >= 0 ? d.facts[idx] : null;
    const next = makeFact(d.versionId, field, value, {
      page: prev?.page ?? 1,
      unit: prev?.unit ?? null,
      valueType: prev?.valueType,
      ...opts,
      itemKey,
    });
    const facts = [...d.facts];
    if (idx >= 0) facts[idx] = next;
    else facts.push(next);
    return { ...d, facts };
  });
}

export function removeFact(docs: DocInput[], docType: DocType, field: FieldKey, itemKey: string | null = null): DocInput[] {
  return cloneDocs(docs).map((d) => (d.docType !== docType ? d : { ...d, facts: d.facts.filter((f) => !(f.field === field && f.itemKey === itemKey)) }));
}

export function removeDoc(docs: DocInput[], docType: DocType): DocInput[] {
  return cloneDocs(docs).filter((d) => d.docType !== docType);
}

/** Replace the document with the same documentKey (new version supersedes the old one). */
export function replaceDoc(docs: DocInput[], next: DocInput): DocInput[] {
  return [...cloneDocs(docs).filter((d) => d.documentKey !== next.documentKey), { ...next, facts: next.facts.map((f) => ({ ...f })) }];
}

export function makeAmendment(partial: Partial<LcAmendment> & Pick<LcAmendment, "changes">): LcAmendment {
  return {
    id: partial.id ?? `am-${partial.number ?? 1}`,
    dealId: partial.dealId ?? "deal-ref",
    number: partial.number ?? 1,
    date: partial.date ?? "2026-11-15",
    status: partial.status ?? "pending",
    text: partial.text ?? "",
    changes: partial.changes,
    documentVersionId: partial.documentVersionId ?? null,
    createdAt: partial.createdAt ?? "2026-11-15T09:00:00.000Z",
  };
}

/** Full engine input for the reference deal; override any part. */
export function referenceCheckInput(overrides: Partial<CheckInput> = {}): CheckInput {
  return {
    terms: referenceTerms(),
    lcConfirmed: true,
    lcLabel: LC_NUMBER,
    lcVersionId: "lcv-ref-1",
    amendments: [],
    documents: referenceDocs(),
    deal: {
      transportMode: REFERENCE_DEAL.transportMode,
      bankRole: REFERENCE_DEAL.bankRole,
      plannedPresentationDate: REFERENCE_DEAL.plannedPresentationDate,
      reportLanguage: REFERENCE_DEAL.reportLanguage,
    },
    today: "2026-11-19",
    lang: "ru",
    ...overrides,
  };
}

/**
 * Shift every date of the reference LC so that the latest shipment is `daysToShipment` days after `today`
 * (used by the "roadmap" demo: "Осталось 10 дней до последней даты отгрузки").
 */
export function shiftedTerms(today: string, daysToShipment = 10): LcTerms {
  const t = referenceTerms();
  const base = Date.UTC(+t.latestShipmentDate!.slice(0, 4), +t.latestShipmentDate!.slice(5, 7) - 1, +t.latestShipmentDate!.slice(8, 10));
  const target = Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10)) + daysToShipment * 86400000;
  const delta = Math.round((target - base) / 86400000);
  const shift = (iso: string | null) => (iso ? new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) + delta * 86400000).toISOString().slice(0, 10) : null);
  return { ...t, issueDate: shift(t.issueDate), latestShipmentDate: shift(t.latestShipmentDate), expiryDate: shift(t.expiryDate) };
}
