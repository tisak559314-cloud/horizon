import { computeDeadlines, diffDays, discrepantDocumentCount, estimateBankFees, weekdayShort } from "@/lib/engine";
import type { BankFeeEstimate, Deal, Lang } from "@/lib/types";
import { latestDoneRun } from "../repos/runs";
import { listTasks } from "../repos/tasks";
import { fmtDate, today } from "../util";
import { currentShippingDocs, lcState, shipmentFor } from "./context";
import { docName } from "./texts";

/** "правило 10" / "10-qoida" / "rule 10" — the way the answer should cite a rule in the user's language (AI-5). */
export function ruleLabel(code: string, lang: Lang): string {
  return lang === "uz" ? `${code}-qoida` : lang === "en" ? `rule ${code}` : `правило ${code}`;
}

/** "через 10 дн." / "10 kundan keyin" / "in 10 days" (negative: overdue). */
export function relDays(n: number, lang: Lang): string {
  if (n === 0) return lang === "uz" ? "bugun" : lang === "en" ? "today" : "сегодня";
  if (n < 0) return lang === "uz" ? `${-n} kun kechikdi` : lang === "en" ? `${-n} days overdue` : `просрочено на ${-n} дн.`;
  return lang === "uz" ? `${n} kundan keyin` : lang === "en" ? `in ${n} days` : `через ${n} дн.`;
}

const HARD: Record<Lang, string> = { ru: "жёсткий срок", uz: "qat'iy muddat", en: "hard deadline" };

/**
 * Compact, data-only context for the AI chat (terms, deadlines, documents, findings, open tasks).
 * Words the model may copy into its answer (rule citations, day counts, weekday names, deadline explanation) are
 * written in `lang`, the language of the user's chat (AI-5). Finding texts stay in the deal's report language.
 */
export function buildChatContext(deal: Deal, lang: Lang = deal.reportLanguage): string {
  const { lc, terms, pending } = lcState(deal.id);
  const t0 = today();
  const out: string[] = [];
  const day = (iso: string | null | undefined) => (iso ? `${fmtDate(iso)} (${weekdayShort(iso, lang)})` : "?");
  out.push(`DEAL: ${deal.title} | mode=${deal.mode} | bank=${deal.bankName ?? "?"} (${deal.bankRole}) | transport=${deal.transportMode} | today=${fmtDate(t0)} (${weekdayShort(t0, lang)})`);
  if (terms) {
    out.push(
      `LC ${terms.lcNumber ?? "?"} (${lc?.confirmed ? "confirmed by user" : "extracted, NOT confirmed"}): ${terms.currency ?? ""} ${terms.amount ?? "?"}` +
        `${terms.amountTolerancePct ? ` +/-${terms.amountTolerancePct.plus}%` : ""}; applicant=${terms.applicant?.name ?? "?"}; beneficiary=${terms.beneficiary?.name ?? "?"}; ` +
        `goods=${(terms.goodsDescription ?? "?").slice(0, 200)}; qty=${terms.quantity ?? "?"} ${terms.quantityUnit ?? ""}; incoterms=${terms.incoterms ?? "?"}; ` +
        `partial=${terms.partialShipments ?? "?"}; transhipment=${terms.transhipment ?? "?"}; route=${terms.placeOfReceipt ?? terms.portOfLoading ?? "?"} → ${terms.placeOfDelivery ?? terms.portOfDischarge ?? "?"}; ` +
        `latestShipment=${fmtDate(terms.latestShipmentDate)}; presentationDays=${terms.presentationPeriodDays ?? "UCP default 21"}; expiry=${fmtDate(terms.expiryDate)} ${terms.expiryPlace ?? ""}; rules=${terms.applicableRules ?? "?"}`,
    );
    if (terms.requiredDocuments?.length)
      out.push("REQUIRED DOCUMENTS:\n" + terms.requiredDocuments.map((r) => `- ${docName(r.docType, lang)}: ${r.description.slice(0, 200)}`).join("\n"));
    if (terms.additionalConditions?.length)
      out.push("ADDITIONAL CONDITIONS:\n" + terms.additionalConditions.slice(0, 12).map((c) => `- ${c.text.slice(0, 200)}`).join("\n"));
    if (pending.length) out.push(`PENDING (not accepted) AMENDMENTS: ${pending.map((a) => `#${a.number}`).join(", ")}`);
    let dl = null;
    try {
      const ship = shipmentFor(deal);
      dl = computeDeadlines(terms, { shipmentDate: ship.date, shipmentSource: ship.source ?? undefined, lang });
    } catch {
      dl = null;
    }
    if (dl) {
      out.push(`DEADLINES: ${dl.basis}`);
      out.push(
        `DEADLINE DATES: latestShipment=${day(dl.latestShipmentDate)}; shipment=${day(dl.shipmentDate)}; lastPresentationDay=${day(dl.lastPresentationDate)}; ` +
          `safePresentBy=${day(dl.recommendedPresentationDate)}; expiry=${day(dl.expiryDate)}`,
      );
    }
  } else {
    out.push("LC: not uploaded yet");
  }
  const docs = currentShippingDocs(deal.id);
  const present = new Set(docs.map((d) => d.docType));
  out.push("UPLOADED DOCUMENTS: " + (docs.length ? docs.map((d) => `${d.label} v${d.version} (${docName(d.docType, lang)})`).join("; ") : "none"));
  if (terms) {
    const missing = [...new Set((terms.requiredDocuments ?? []).map((r) => r.docType))].filter((t) => !present.has(t));
    out.push("MISSING REQUIRED DOCUMENTS: " + (missing.length ? missing.map((t) => docName(t, lang)).join(", ") : "none"));
  }
  const run = latestDoneRun(deal.id);
  if (run?.result) {
    const s = run.result.summary;
    out.push(`LATEST CHECK (${run.createdAt.slice(0, 10)}${run.stale ? ", STALE — inputs changed" : ""}): ok=${s.ok}, discrepancy=${s.discrepancy}, needs_review=${s.needs_review}, not_applicable=${s.not_applicable}`);
    const open = run.result.findings.filter((f) => f.status === "discrepancy" || f.status === "needs_review").slice(0, 15);
    for (const f of open) out.push(`- [${f.status}] ${ruleLabel(f.ruleCode, lang)}: ${f.title} — ${f.message.slice(0, 300)}${f.action ? ` | action: ${f.action.slice(0, 200)}` : ""}`);
    out.push(`FINAL LINE: ${run.result.finalLine}`);
  } else {
    out.push("LATEST CHECK: none yet");
  }
  const tasks = listTasks(deal.id).filter((t) => t.status !== "done").slice(0, 15);
  if (tasks.length)
    out.push(
      "OPEN TASKS:\n" +
        tasks.map((t) => `- ${t.title}${t.dueDate ? ` — ${fmtDate(t.dueDate)} (${relDays(diffDays(t0, t.dueDate), lang)})` : ""}${t.hard ? ` [${HARD[lang]}]` : ""}`).join("\n"),
    );
  return out.join("\n").slice(0, 12000);
}

export function bankForDeal(deal: Deal): "KDB" | "TRUSTBANK" | "OTHER" {
  const n = (deal.bankName ?? "").toLowerCase();
  if (n.includes("kdb")) return "KDB";
  if (n.includes("trust")) return "TRUSTBANK";
  return "OTHER";
}

export function feesForDeal(deal: Deal): { estimates: BankFeeEstimate[]; discrepantDocuments: number } {
  const { terms } = lcState(deal.id);
  const run = latestDoneRun(deal.id);
  const discrepantDocuments = run?.result ? discrepantDocumentCount(run.result.findings) : 0;
  const estimates = estimateBankFees({
    bank: bankForDeal(deal),
    role: deal.bankRole,
    lcAmount: terms?.amount ?? 0,
    currency: terms?.currency ?? "USD",
    discrepantDocuments,
    lang: deal.reportLanguage,
  });
  return { estimates, discrepantDocuments };
}
