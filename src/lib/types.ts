/**
 * Aniq — shared domain contract.
 * Every module (engine, ai, db/api, ui) imports types from here. Do not duplicate these shapes.
 * Spec: ../TradeCheck_AI_Guide_UZ.pdf (pages 13–20).
 */

export type Lang = "ru" | "uz" | "en";

/* ───────────────────────── Documents ───────────────────────── */

export type DocType =
  | "LC" // letter of credit (MT700 or free text)
  | "LC_AMENDMENT" // MT707 / amendment letter
  | "INVOICE" // commercial invoice
  | "PACKING_LIST"
  | "CMR" // road consignment note
  | "CERT_ORIGIN" // certificate of origin
  | "BILL_OF_LADING" // sea — v1: shown as "manual check / not covered"
  | "AIR_WAYBILL" // air — v1: "manual check / not covered"
  | "INSURANCE"
  | "INSPECTION"
  | "OTHER";

export const SHIPPING_DOC_TYPES: DocType[] = [
  "INVOICE",
  "PACKING_LIST",
  "CMR",
  "CERT_ORIGIN",
  "BILL_OF_LADING",
  "AIR_WAYBILL",
  "INSURANCE",
  "INSPECTION",
  "OTHER",
];

export type TransportMode = "road" | "sea" | "air" | "rail" | "multimodal";

export type ProcessingStatus = "uploaded" | "processing" | "ready" | "error";

export interface DocumentVersion {
  id: string;
  dealId: string;
  docType: DocType;
  /** Stable logical id of the document across versions (e.g. all versions of PL-01 share it). */
  documentKey: string;
  /** Human label, e.g. "PL-01" or "INV-045". */
  label: string;
  version: number; // 1, 2, ...
  previousVersionId: string | null;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  pages: number | null;
  issuer: string | null;
  source: "upload" | "generated" | "seed";
  status: ProcessingStatus;
  statusMessage: string | null;
  /** Extraction method actually used. */
  extractor: "ai" | "text" | "manual" | "seed" | "generated" | null;
  /** true when a newer version of the same documentKey exists. */
  superseded: boolean;
  createdAt: string; // ISO datetime
  createdBy: string | null; // user id
}

/* ───────────────────────── Facts ───────────────────────── */

/**
 * Canonical field keys. Line-level facts use `itemKey` ("1", "2", ...) with an `item.` prefixed field.
 * Values are stored as raw text + a normalized value (number / ISO date / string / boolean).
 */
export type FieldKey =
  // identity & references
  | "doc_number"
  | "doc_date"
  | "lc_number_ref"
  | "invoice_number_ref"
  | "seller_name"
  | "seller_address"
  | "buyer_name"
  | "buyer_address"
  | "consignee_name"
  | "notify_party"
  | "issuer_name"
  // goods & money
  | "goods_description"
  | "currency"
  | "unit_price"
  | "total_quantity"
  | "quantity_unit" // "PCS", "KG", ...
  | "total_amount"
  | "discount_amount"
  | "charges_amount"
  | "incoterms"
  | "origin_country"
  // packing & weights
  | "total_packages" // number of cartons/places
  | "package_unit" // "CTN", "PLT", ...
  | "net_weight"
  | "gross_weight"
  // transport
  | "place_of_receipt" // CMR box: place of taking over
  | "place_of_dispatch"
  | "place_of_delivery" // destination
  | "shipment_date" // CMR: date of taking over / on-board date
  | "carrier_name"
  | "vehicle_number"
  // authentication
  | "signed" // boolean
  | "stamp_present" // boolean
  | "carrier_mark_present" // boolean (CMR carrier signature/stamp)
  | "corrections_present" // boolean (visible corrections)
  | "corrections_authenticated" // boolean
  // line items
  | "item.description"
  | "item.quantity"
  | "item.unit"
  | "item.unit_price"
  | "item.amount"
  | "item.cartons" // packing line: number of cartons
  | "item.pcs_per_carton" // packing line: pieces per carton
  | "item.net_weight"
  | "item.gross_weight";

export const FIELD_KEYS: FieldKey[] = [
  "doc_number", "doc_date", "lc_number_ref", "invoice_number_ref", "seller_name", "seller_address",
  "buyer_name", "buyer_address", "consignee_name", "notify_party", "issuer_name", "goods_description",
  "currency", "unit_price", "total_quantity", "quantity_unit", "total_amount", "discount_amount",
  "charges_amount", "incoterms", "origin_country", "total_packages", "package_unit", "net_weight",
  "gross_weight", "place_of_receipt", "place_of_dispatch", "place_of_delivery", "shipment_date",
  "carrier_name", "vehicle_number", "signed", "stamp_present", "carrier_mark_present",
  "corrections_present", "corrections_authenticated", "item.description", "item.quantity", "item.unit",
  "item.unit_price", "item.amount", "item.cartons", "item.pcs_per_carton", "item.net_weight",
  "item.gross_weight",
];

export type FactValueType = "number" | "money" | "date" | "text" | "boolean" | "weight" | "quantity";

export type FactStatus =
  | "extracted" // read automatically, not yet confirmed by a human
  | "confirmed" // confirmed (or entered) by a human / trusted source
  | "unreadable" // the fragment exists but cannot be read reliably (e.g. 99 vs 89)
  | "missing"; // the field is absent in the document

export interface Fact {
  id: string;
  documentVersionId: string;
  field: FieldKey;
  /** For line-level facts: "1", "2", ... (row order in the document). null for header facts. */
  itemKey: string | null;
  valueType: FactValueType;
  /** Verbatim text as it appears in the document, e.g. "99 PCS / CTN" or "21 t". */
  rawText: string | null;
  /**
   * Normalized value used by the engine:
   *  number/money/weight/quantity → number (weights ALWAYS in kg after normalization)
   *  date → "YYYY-MM-DD" (null if ambiguous)
   *  boolean → true/false
   *  text → string
   */
  value: string | number | boolean | null;
  /** Unit after normalization: "kg", "PCS", "CTN", "USD", ... */
  unit: string | null;
  page: number | null;
  /** Bounding box on the page in relative coords [x, y, w, h] (0..1). Optional. */
  bbox: [number, number, number, number] | null;
  /** Short verbatim quote (line) supporting the value. */
  quote: string | null;
  confidence: number | null; // 0..1
  status: FactStatus;
  source: "ai" | "text" | "manual" | "generated" | "seed";
  confirmedBy: string | null;
  confirmedAt: string | null;
  note: string | null;
}

/** What an extractor returns before persistence (ids are assigned by the DB layer). */
export type ExtractedFact = Omit<
  Fact,
  "id" | "documentVersionId" | "confirmedBy" | "confirmedAt" | "note"
>;

export interface FactHistoryEntry {
  id: string;
  factId: string;
  oldValue: string | number | boolean | null;
  newValue: string | number | boolean | null;
  oldStatus: FactStatus;
  newStatus: FactStatus;
  reason: string | null;
  userId: string | null;
  at: string;
}

/* ───────────────────────── Letter of credit ───────────────────────── */

export type Qualifier = "exact" | "about" | "maximum" | "minimum" | null;
export type BankRole = "advising" | "confirming" | "nominated" | "negotiating" | "paying" | "issuing" | "unknown";
export type PaymentTerms = "sight" | "deferred" | "acceptance" | "negotiation" | "mixed" | "unknown";

export interface PartyInfo {
  name: string | null;
  address: string | null;
  country: string | null;
}

export interface RequiredDocument {
  id: string; // stable within the LC, e.g. "rd1"
  docType: DocType;
  /** Verbatim LC wording, e.g. "Signed commercial invoice in 3 originals indicating LC number". */
  description: string;
  originals: number | null;
  copies: number | null;
  /** Who must issue it, if stated (e.g. "Chamber of Commerce and Industry of Uzbekistan"). */
  issuer: string | null;
  /** References the document must contain, e.g. ["invoice_number", "lc_number"]. */
  mustReference: Array<"invoice_number" | "lc_number" | "contract_number">;
  mustBeSigned: boolean | null;
  page: number | null;
  quote: string | null;
}

export interface LcCondition {
  id: string;
  text: string; // verbatim
  /** Engine-understood category; "other" means it goes to manual review. */
  kind: "presentation" | "documents" | "goods" | "transport" | "payment" | "charges" | "other";
  page: number | null;
}

export interface SourceRef {
  quote: string | null;
  page: number | null;
  confidence: number | null; // 0..1
}

export interface LcTerms {
  lcNumber: string | null;
  formOfCredit: string | null; // "IRREVOCABLE"
  issueDate: string | null; // YYYY-MM-DD
  applicableRules: string | null; // "UCP LATEST VERSION" / "UCP 600"
  issuingBank: string | null;
  advisingBank: string | null;
  nominatedBank: string | null;
  /** Role of the exporter's bank (where documents are presented). Affects fee estimate. */
  exporterBankRole: BankRole;
  applicant: PartyInfo; // buyer
  beneficiary: PartyInfo; // exporter / seller
  currency: string | null; // ISO 4217
  amount: number | null;
  amountQualifier: Qualifier;
  /** Explicit tolerance, e.g. {plus: 5, minus: 5} for "+/- 5%". null when none stated. */
  amountTolerancePct: { plus: number; minus: number } | null;
  goodsDescription: string | null;
  quantity: number | null;
  quantityUnit: string | null; // PCS
  quantityQualifier: Qualifier;
  quantityTolerancePct: { plus: number; minus: number } | null;
  unitPrice: number | null;
  incoterms: string | null; // e.g. "DAP BERLIN"
  partialShipments: "allowed" | "prohibited" | null;
  transhipment: "allowed" | "prohibited" | null;
  transportMode: TransportMode | null;
  placeOfReceipt: string | null; // taking in charge / dispatch
  portOfLoading: string | null;
  portOfDischarge: string | null;
  placeOfDelivery: string | null; // final destination
  latestShipmentDate: string | null; // YYYY-MM-DD (inclusive)
  /** Days after shipment within which documents must be presented. null → UCP 14(c) default 21 applies if applicable. */
  presentationPeriodDays: number | null;
  expiryDate: string | null; // YYYY-MM-DD
  expiryPlace: string | null;
  paymentTerms: PaymentTerms;
  deferredDays: number | null;
  /** Previously used amount under this LC (for rule 08). */
  previouslyDrawnAmount: number | null;
  requiredDocuments: RequiredDocument[];
  additionalConditions: LcCondition[];
  charges: string | null;
  /** Per-field provenance: key = LcTerms field name. */
  sources: Partial<Record<string, SourceRef>>;
}

export type AmendmentStatus = "pending" | "accepted" | "rejected";

export interface LcAmendment {
  id: string;
  dealId: string;
  number: number; // 1, 2, ...
  date: string | null;
  status: AmendmentStatus;
  /** Free text of the amendment. */
  text: string;
  /** Structured changes the amendment proposes. Only applied to effective terms when status === "accepted". */
  changes: Partial<Omit<LcTerms, "sources" | "requiredDocuments" | "additionalConditions">> & {
    requiredDocuments?: RequiredDocument[];
    removeRequiredDocumentIds?: string[];
  };
  documentVersionId: string | null;
  createdAt: string;
}

/** Stored LC version: the extraction of one LC document version. */
export interface LcVersion {
  id: string;
  dealId: string;
  documentVersionId: string | null; // null if entered manually
  terms: LcTerms;
  /** Human confirmed the extracted terms. Engine treats unconfirmed terms as "extracted" (still usable, but flagged). */
  confirmed: boolean;
  confirmedBy: string | null;
  createdAt: string;
}

/* ───────────────────────── Checks / findings ───────────────────────── */

export type RuleCode =
  | "01" // LC version & amendments
  | "02" // document set completeness
  | "03" // roles / party names
  | "04" // reference numbers
  | "05" // goods description
  | "06" // currency
  | "07" // value: price × qty
  | "08" // LC amount limit / availability
  | "09" // tolerances / exact quantity / partial shipments
  | "10" // packing: cartons × pcs = total
  | "11" // weight: net ≤ gross
  | "12" // consignment: packages & gross weight across docs
  | "13" // route / places
  | "14" // shipment date vs latest shipment date
  | "15" // presentation period & expiry
  | "16" // authentication: signatures, stamps, carrier mark
  | "17" // origin
  | "18"; // corrections & versions

export type FindingStatus =
  | "ok" // Совпадает — rule satisfied on confirmed data
  | "discrepancy" // Расхождение — conflicting values shown with sources
  | "needs_review" // Нужна проверка — unreadable field, incomplete condition, specialist question
  | "not_applicable"; // Не применяется — rule excluded for a stated reason

export type Severity = "critical" | "major" | "minor" | "info";

export type Responsible = "warehouse" | "accountant" | "logistics" | "manager" | "bank" | "specialist" | "issuer";

export interface FindingRef {
  documentVersionId: string | null; // null when the reference is the LC terms
  docType: DocType;
  docLabel: string; // "PL-01 v1", "LC-2026-001"
  field: string | null;
  itemKey: string | null;
  page: number | null;
  quote: string | null;
  value: string | number | boolean | null;
  factId: string | null;
}

export interface Finding {
  id: string; // assigned when persisted; engine may put a temporary id
  /** Stable key for comparing runs: `${ruleCode}:${scope}` e.g. "10:PL:PL-01" — same issue in a new run gets the same key. */
  key: string;
  ruleCode: RuleCode;
  ruleVersion: string; // e.g. "10@1.0"
  status: FindingStatus;
  severity: Severity;
  title: string; // short, e.g. "Разница в 1 000 шт."
  message: string; // what was found & what it means
  action: string | null; // recommended action
  responsible: Responsible | null;
  /** Requirement wording from the LC that this check is based on (verbatim), if any. */
  requirementQuote: string | null;
  details: {
    expected?: string | number | null;
    actual?: string | number | null;
    computed?: string | number | null;
    difference?: string | number | null;
    unit?: string | null;
    reason?: string | null; // for not_applicable / needs_review
    [k: string]: unknown;
  };
  refs: FindingRef[];
  /** Documents affected (versionIds) — used for bank fee estimate (one fee per discrepant document). */
  affectedDocumentVersionIds: string[];
}

export interface Coverage {
  /** Documents the LC requires (resolved through effective terms). */
  required: Array<{ requiredDocumentId: string; docType: DocType; description: string; present: boolean; documentVersionId: string | null }>;
  missing: DocType[];
  /** Documents whose type the engine cannot check in v1 (sea/air transport docs etc.). */
  notCovered: Array<{ docType: DocType; reason: string }>;
  /** Things the user must verify manually (originals, signatures, number of copies...). */
  manualChecks: string[];
  /** true only when every required document is present and all rules ran on confirmed data. */
  complete: boolean;
}

export interface CheckSummary {
  ok: number;
  discrepancy: number;
  needs_review: number;
  not_applicable: number;
}

export interface CheckResult {
  findings: Finding[];
  coverage: Coverage;
  summary: CheckSummary;
  /** Final report line, e.g. "По выполненным автоматическим проверкам открытых расхождений нет. …" */
  finalLine: string;
}

export type RunStatus = "queued" | "running" | "done" | "error";

export interface CheckRun {
  id: string;
  dealId: string;
  idempotencyKey: string | null;
  inputVersionIds: string[];
  lcVersionId: string | null;
  rulesVersion: string;
  status: RunStatus;
  error: string | null;
  result: CheckResult | null;
  aiSummary: AiSummary | null;
  /** true when inputs changed after this run (a newer document version / LC edit exists). */
  stale: boolean;
  createdAt: string;
  createdBy: string | null;
}

/** Comparing two runs (spec p.16 step 6). */
export interface RunDiff {
  closed: Finding[]; // was discrepancy/needs_review, now ok or gone
  opened: Finding[]; // new problems
  unchanged: Finding[];
}

export interface AiSummary {
  verdict: "ready" | "fix_needed" | "blocked";
  headline: string;
  pros: string[]; // what is in order
  cons: string[]; // discrepancies / risks
  recommendations: string[];
  generatedBy: "ai" | "rules";
  model: string | null;
}

/* ───────────────────────── Roadmap & deadlines ───────────────────────── */

export type TaskStatus = "todo" | "in_progress" | "done" | "blocked";

export type MilestoneKind =
  | "lc_review" // review LC, request amendments
  | "amendment"
  | "production"
  | "certificate" // obtain certificate of origin / other certificates
  | "transport_booking"
  | "document_prep" // prepare invoice / packing list
  | "shipment" // latest shipment date (hard)
  | "transport_doc" // obtain CMR / B/L
  | "precheck" // run Aniq check before presentation
  | "presentation" // presentation deadline (hard)
  | "expiry" // LC expiry (hard)
  | "payment" // expected payment
  | "repatriation" // currency repatriation (180 days) — informational
  | "custom";

export interface RoadmapTask {
  id: string;
  dealId: string;
  kind: MilestoneKind;
  title: string;
  description: string | null;
  dueDate: string | null; // YYYY-MM-DD
  /** Hard deadlines come from the LC / law; soft ones are recommendations. */
  hard: boolean;
  status: TaskStatus;
  responsible: Responsible | null;
  docType: DocType | null; // linked document type, if any
  source: "rules" | "ai" | "user";
  /** Explanation of how the date was computed, e.g. "18.11 + 10 дней = 28.11 (суббота) → подать до пт 27.11". */
  dateBasis: string | null;
  order: number;
  createdAt: string;
  completedAt: string | null;
}

export interface DeadlineInfo {
  latestShipmentDate: string | null;
  expiryDate: string | null;
  /** Actual or planned shipment date used for presentation calc. */
  shipmentDate: string | null;
  /**
   * Where shipmentDate came from: the transport document («actual»), the deal's planned date, or the LC's latest
   * shipment date when neither is known; null without any date. Absent when the caller did not say (UI infers it).
   */
  shipmentSource?: "actual" | "planned" | "latest" | null;
  presentationPeriodDays: number; // effective (LC value or 21 by UCP 14(c))
  presentationPeriodSource: "lc" | "ucp_default";
  /** min(shipment + period, expiry) */
  lastPresentationDate: string | null;
  /** If lastPresentationDate is a weekend/holiday: the previous working day suggested to be safe. */
  recommendedPresentationDate: string | null;
  limitingFactor: "period" | "expiry" | null;
  basis: string; // human explanation
  warnings: string[];
}

/* ───────────────────────── Notifications ───────────────────────── */

export type NotificationChannel = "inapp" | "push" | "telegram";

export interface AppNotification {
  id: string;
  userId: string;
  dealId: string | null;
  taskId: string | null;
  kind: "deadline" | "overdue" | "check_done" | "document_ready" | "system";
  title: string;
  body: string;
  /** Days left at the moment of creation (null for non-deadline). */
  daysLeft: number | null;
  severity: "info" | "warning" | "critical";
  read: boolean;
  /** Dedupe key: one notification per (task, threshold). */
  dedupeKey: string | null;
  url: string | null;
  createdAt: string;
}

export interface UserSettings {
  userId: string;
  lang: Lang;
  /** Days-before thresholds that trigger reminders. Default [14, 10, 7, 3, 1, 0]. */
  reminderDays: number[];
  channels: { inapp: boolean; push: boolean; telegram: boolean };
  telegramChatId: string | null;
}

/* ───────────────────────── Deals ───────────────────────── */

export type DealMode = "roadmap" | "check";

export interface Deal {
  id: string;
  orgId: string;
  title: string; // e.g. "LC-2026-001 · Berlin Fashion GmbH"
  mode: DealMode;
  lcNumber: string | null;
  reportLanguage: Lang;
  transportMode: TransportMode;
  bankName: string | null; // exporter's bank (where documents are presented)
  bankRole: BankRole;
  plannedPresentationDate: string | null;
  plannedShipmentDate: string | null;
  timezone: string; // "Asia/Tashkent"
  createdAt: string;
  createdBy: string | null;
}

export interface DealSummary extends Deal {
  nextDeadline: { title: string; date: string; daysLeft: number; hard: boolean } | null;
  /** Open tasks whose due date has passed (status ≠ done). */
  overdueCount: number;
  /** The open task that is overdue the longest (daysLeft < 0), or null when nothing is overdue. */
  oldestOverdue: { title: string; date: string; daysLeft: number; hard: boolean } | null;
  openFindings: number;
  documentsCount: number;
  lastRunAt: string | null;
  progress: { done: number; total: number };
}

/* ───────────────────────── Document builder (AI drafts) ───────────────────────── */

export type DraftDocType = "INVOICE" | "PACKING_LIST" | "CERT_ORIGIN_APPLICATION" | "CMR_INSTRUCTIONS" | "COVER_LETTER";

/** Data the user submits; the builder assembles a full document consistent with the LC. */
export interface DraftInput {
  docNumber?: string | null;
  docDate?: string | null;
  invoiceNumber?: string | null; // reference for PL / CO
  /** Packing lines (PL): cartons × pcs per carton. */
  packages?: Array<{ description?: string | null; cartons: number; pcsPerCarton: number; netWeightKg?: number | null; grossWeightKg?: number | null }>;
  quantity?: number | null;
  unitPrice?: number | null;
  netWeightKg?: number | null;
  grossWeightKg?: number | null;
  shipmentDate?: string | null;
  vehicleNumber?: string | null;
  carrierName?: string | null;
  marks?: string | null; // shipping marks
  notes?: string | null; // free text from user
}

export interface DraftLine {
  description: string;
  quantity: number | null;
  unit: string | null;
  unitPrice: number | null;
  amount: number | null;
  cartons?: number | null;
  pcsPerCarton?: number | null;
  netWeightKg?: number | null;
  grossWeightKg?: number | null;
}

export interface DraftDocument {
  id: string;
  dealId: string;
  docType: DraftDocType;
  title: string; // "COMMERCIAL INVOICE"
  number: string | null;
  date: string | null;
  /** Ordered header blocks: label/value pairs printed on the document. */
  header: Array<{ label: string; value: string }>;
  lines: DraftLine[];
  totals: Array<{ label: string; value: string }>;
  /** Mandatory statements copied from LC (e.g. "WE CERTIFY THAT GOODS ARE OF UZBEKISTAN ORIGIN"). */
  statements: string[];
  footer: string | null;
  /** AI / rules notes for the user: what was taken from LC, what to double-check. */
  notes: string[];
  /** Pre-check warnings computed by the engine on this draft. */
  warnings: string[];
  input: DraftInput;
  generatedBy: "ai" | "rules";
  attachedDocumentVersionId: string | null;
  createdAt: string;
}

/* ───────────────────────── Cost of delay (CFO calculator) ───────────────────────── */

export type DayBasis = 365 | 360;

export interface DelayScenarioInput {
  currency: string; // "USD"
  openingBalance: number; // cash on day 0
  expectedReceipt: number; // LC proceeds
  delayDays: number; // payment delay
  /** Production loan that would be repaid on day 0 if paid on time. */
  loanToRepay: number;
  loanRatePct: number; // annual %
  /** Can the existing loan be extended? If not, the shortfall on day 0 is reported. */
  loanExtensionAllowed: boolean;
  /** Mandatory outgoing payments (salaries, rent) — day offset from expected payment date. */
  payments: Array<{ label: string; day: number; amount: number }>;
  bridgeRatePct: number; // annual % on the gap loan
  basis: DayBasis;
  /** Other confirmed extra costs (re-issuing, courier), already in currency. */
  extraCosts: Array<{ label: string; amount: number }>;
}

export interface DelayScenarioResult {
  onTime: { rows: Array<{ label: string; amount: number }>; endBalance: number };
  delayed: { rows: Array<{ label: string; amount: number }>; endBalance: number; shortfall: number };
  bridgeLoan: { amount: number; days: number; interest: number } | null;
  loanExtraInterest: number;
  extraCostsTotal: number;
  totalExtraCost: number; // interest + extra costs (cents-rounded per item)
  balanceAfterCosts: number;
  dayZeroShortfallIfNoExtension: number | null;
  steps: string[]; // human readable formulas
}

export interface BankFeeEstimate {
  bank: string;
  tariffItem: string; // "KDB 9.2.10"
  conditional: boolean; // true when bank role unknown → shown as an example only
  discrepantDocuments: number;
  amountUzs: number | null;
  amountUsd: number | null;
  formula: string;
  note: string;
}

/* ───────────────────────── Users / orgs ───────────────────────── */

export interface User {
  id: string;
  orgId: string;
  email: string;
  name: string;
  role: "manager" | "reviewer" | "admin";
  createdAt: string;
}

export interface Org {
  id: string;
  name: string;
  createdAt: string;
}

/* ───────────────────────── API envelopes ───────────────────────── */

export interface ApiError {
  error: { code: string; message: string };
}

export interface DealDetail {
  deal: Deal;
  lc: LcVersion | null;
  /** Effective terms = LC terms + accepted amendments. */
  effectiveTerms: LcTerms | null;
  amendments: LcAmendment[];
  documents: DocumentVersion[]; // all versions, newest first
  tasks: RoadmapTask[];
  deadlines: DeadlineInfo | null;
  latestRun: CheckRun | null;
  drafts: DraftDocument[];
  ai: AiStatus;
}

export interface AiStatus {
  enabled: boolean;
  model: string;
  reason: string | null; // why disabled
}
