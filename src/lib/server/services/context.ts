import { computeDeadlines, effectiveTerms, isValidIso } from "@/lib/engine";
import type { DeadlineInfo, Deal, DocType, LcAmendment, LcTerms, LcVersion } from "@/lib/types";
import { currentDocs, listFacts } from "../repos/documents";
import { latestLc, listAmendments } from "../repos/lc";
import { markRunsStale } from "../repos/runs";

export interface LcState {
  lc: LcVersion | null;
  amendments: LcAmendment[];
  /** LC terms with accepted amendments applied (null when no LC yet). */
  terms: LcTerms | null;
  pending: LcAmendment[];
}

export function lcState(dealId: string): LcState {
  const lc = latestLc(dealId);
  const amendments = listAmendments(dealId);
  if (!lc || !lc.terms) return { lc, amendments, terms: null, pending: amendments.filter((a) => a.status === "pending") };
  try {
    const eff = effectiveTerms(lc.terms, amendments);
    return { lc, amendments, terms: eff.terms, pending: eff.pending };
  } catch {
    return { lc, amendments, terms: lc.terms, pending: amendments.filter((a) => a.status === "pending") };
  }
}

const NON_SHIPPING: DocType[] = ["LC", "LC_AMENDMENT"];

/** Latest ready shipping documents (LC and amendments excluded). */
export function currentShippingDocs(dealId: string) {
  return currentDocs(dealId).filter((d) => !NON_SHIPPING.includes(d.docType));
}

export function presentDocTypes(dealId: string): DocType[] {
  return [...new Set(currentShippingDocs(dealId).map((d) => d.docType))];
}

/** Actual shipment date from the current transport document (CMR / B/L / AWB); null while the goods are not shipped. */
export function actualShipmentDateFor(deal: Deal): string | null {
  const transport = currentShippingDocs(deal.id).filter((d) => ["CMR", "BILL_OF_LADING", "AIR_WAYBILL"].includes(d.docType));
  for (const d of transport) {
    const f = listFacts(d.id).find((x) => x.field === "shipment_date" && typeof x.value === "string" && isValidIso(x.value));
    if (f) return f.value as string;
  }
  return null;
}

/** The shipment date deadlines are computed from and where it came from: the transport document, else the planned date. */
export function shipmentFor(deal: Deal): { date: string | null; source: "actual" | "planned" | null } {
  const actual = actualShipmentDateFor(deal);
  if (actual) return { date: actual, source: "actual" };
  return deal.plannedShipmentDate ? { date: deal.plannedShipmentDate, source: "planned" } : { date: null, source: null };
}

export function deadlinesFor(deal: Deal, terms: LcTerms | null): DeadlineInfo | null {
  if (!terms) return null;
  try {
    const s = shipmentFor(deal);
    return computeDeadlines(terms, { shipmentDate: s.date, shipmentSource: s.source ?? undefined, lang: deal.reportLanguage });
  } catch {
    return null;
  }
}

/** Any input change (document version, fact edit, LC edit, amendment status) makes existing reports stale. */
export function inputsChanged(dealId: string): void {
  markRunsStale(dealId);
}
