/**
 * Effective LC terms = original terms + ACCEPTED amendments (in number order).
 * Pending amendments are returned separately; rejected ones are ignored.
 */
import type { LcAmendment, LcTerms, RequiredDocument, RuleCode } from "../types";

export function effectiveTerms(
  terms: LcTerms,
  amendments: LcAmendment[],
): { terms: LcTerms; pending: LcAmendment[]; applied: string[] } {
  const sorted = [...amendments].sort((a, b) => a.number - b.number);
  let out: LcTerms = {
    ...terms,
    applicant: { ...terms.applicant },
    beneficiary: { ...terms.beneficiary },
    requiredDocuments: terms.requiredDocuments.map((d) => ({ ...d, mustReference: [...d.mustReference] })),
    additionalConditions: terms.additionalConditions.map((c) => ({ ...c })),
    sources: { ...terms.sources },
  };
  const applied: string[] = [];
  for (const a of sorted) {
    if (a.status !== "accepted") continue;
    out = applyChanges(out, a.changes);
    applied.push(a.id);
  }
  const pending = sorted.filter((a) => a.status === "pending");
  return { terms: out, pending, applied };
}

function applyChanges(t: LcTerms, ch: LcAmendment["changes"]): LcTerms {
  const { requiredDocuments, removeRequiredDocumentIds, applicant, beneficiary, ...scalars } = ch;
  const next: LcTerms = { ...t };
  for (const [k, v] of Object.entries(scalars)) {
    if (v === undefined) continue;
    (next as unknown as Record<string, unknown>)[k] = v;
  }
  if (applicant) next.applicant = { ...t.applicant, ...applicant };
  if (beneficiary) next.beneficiary = { ...t.beneficiary, ...beneficiary };
  let docs: RequiredDocument[] = t.requiredDocuments;
  if (removeRequiredDocumentIds?.length) docs = docs.filter((d) => !removeRequiredDocumentIds.includes(d.id));
  if (requiredDocuments?.length) {
    const byId = new Map(docs.map((d) => [d.id, d] as const));
    for (const d of requiredDocuments) byId.set(d.id, { ...d });
    docs = [...byId.values()];
  }
  next.requiredDocuments = docs;
  return next;
}

/** Which LC fields an amendment changes (keys with a defined value). */
export function changedFields(a: LcAmendment): string[] {
  return Object.entries(a.changes)
    .filter(([, v]) => v !== undefined && !(Array.isArray(v) && v.length === 0))
    .map(([k]) => k);
}

/** LC field → rules whose conclusion depends on it. */
export const FIELD_RULES: Record<string, RuleCode[]> = {
  latestShipmentDate: ["14", "15"],
  expiryDate: ["15"],
  expiryPlace: ["15"],
  presentationPeriodDays: ["15"],
  amount: ["07", "08"],
  amountQualifier: ["08"],
  amountTolerancePct: ["08"],
  previouslyDrawnAmount: ["08"],
  currency: ["06", "08"],
  unitPrice: ["07"],
  quantity: ["09"],
  quantityUnit: ["09"],
  quantityQualifier: ["09"],
  quantityTolerancePct: ["09"],
  partialShipments: ["09"],
  requiredDocuments: ["02"],
  removeRequiredDocumentIds: ["02"],
  goodsDescription: ["05"],
  applicant: ["03"],
  beneficiary: ["03"],
  lcNumber: ["04"],
  placeOfReceipt: ["13"],
  placeOfDelivery: ["13"],
  portOfLoading: ["13"],
  portOfDischarge: ["13"],
  transportMode: ["13"],
  transhipment: ["13"],
};

/** Map rule → the first pending amendment (lowest number) that blocks it, with the fields concerned. */
export function blockedRules(pending: LcAmendment[]): Map<RuleCode, { amendment: LcAmendment; fields: string[] }> {
  const out = new Map<RuleCode, { amendment: LcAmendment; fields: string[] }>();
  for (const a of [...pending].sort((x, y) => x.number - y.number)) {
    for (const f of changedFields(a)) {
      for (const r of FIELD_RULES[f] ?? []) {
        const cur = out.get(r);
        if (!cur) out.set(r, { amendment: a, fields: [f] });
        else if (cur.amendment.id === a.id && !cur.fields.includes(f)) cur.fields.push(f);
      }
    }
  }
  return out;
}
