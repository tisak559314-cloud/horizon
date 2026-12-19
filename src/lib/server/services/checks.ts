import { RULES_VERSION, runChecks, type CheckInput, type DocInput } from "@/lib/engine";
import { summarizeFindings } from "@/lib/ai";
import type { AiSummary, CheckResult, CheckRun, Deal, Lang, LcTerms } from "@/lib/types";
import { listFacts } from "../repos/documents";
import { finishRun, getRunByKey, insertRun, markRunsStale } from "../repos/runs";
import { today } from "../util";
import { currentShippingDocs, lcState } from "./context";

/** Builds the engine input from the current deal state (effective LC + latest ready document versions + facts). */
export function buildCheckInput(deal: Deal): { input: CheckInput; lcVersionId: string | null } {
  const { lc, amendments } = lcState(deal.id);
  const documents: DocInput[] = currentShippingDocs(deal.id).map((d) => ({
    versionId: d.id,
    docType: d.docType,
    label: d.label,
    version: d.version,
    documentKey: d.documentKey,
    facts: listFacts(d.id),
  }));
  const input: CheckInput = {
    terms: lc?.terms ?? null,
    lcConfirmed: !!lc?.confirmed,
    lcLabel: lc?.terms?.lcNumber || deal.lcNumber || "LC",
    lcVersionId: lc?.id ?? null,
    amendments,
    documents,
    deal: {
      transportMode: deal.transportMode,
      bankRole: deal.bankRole,
      plannedPresentationDate: deal.plannedPresentationDate,
      reportLanguage: deal.reportLanguage,
    },
    today: today(),
    lang: deal.reportLanguage,
  };
  return { input, lcVersionId: lc?.id ?? null };
}

/** Deterministic summary used when the AI summary fails. */
export function rulesSummary(result: CheckResult, lang: Lang): AiSummary {
  const open = result.findings.filter((f) => f.status === "discrepancy");
  const review = result.findings.filter((f) => f.status === "needs_review");
  const ok = result.findings.filter((f) => f.status === "ok");
  const verdict: AiSummary["verdict"] = open.length ? "fix_needed" : review.length || !result.coverage.complete ? "blocked" : "ready";
  const L = {
    ru: { ready: "Открытых расхождений нет", fix: `Найдено расхождений: ${open.length}`, block: `Нужна проверка: ${review.length}` },
    uz: { ready: "Ochiq nomuvofiqliklar yo'q", fix: `Nomuvofiqliklar: ${open.length}`, block: `Tekshirish kerak: ${review.length}` },
    en: { ready: "No open discrepancies", fix: `Discrepancies found: ${open.length}`, block: `Needs review: ${review.length}` },
  }[lang];
  return {
    verdict,
    headline: verdict === "ready" ? L.ready : verdict === "fix_needed" ? L.fix : L.block,
    pros: ok.slice(0, 8).map((f) => f.title),
    cons: [...open, ...review].slice(0, 10).map((f) => `${f.title}: ${f.message}`),
    recommendations: [...open, ...review].map((f) => f.action).filter((a): a is string => !!a).slice(0, 8),
    generatedBy: "rules",
    model: null,
  };
}

export async function summarize(result: CheckResult, terms: LcTerms | null, lang: Lang): Promise<AiSummary> {
  try {
    const s = await summarizeFindings({ result, terms, lang });
    if (s && typeof s.headline === "string") return s;
    return rulesSummary(result, lang);
  } catch {
    return rulesSummary(result, lang);
  }
}

/**
 * Runs all checks for a deal. Same Idempotency-Key on the same deal returns the existing run (no second run).
 * The run row is reserved synchronously before the async AI summary, so concurrent duplicates collapse too.
 */
export async function runCheck(deal: Deal, userId: string | null, idempotencyKey: string | null): Promise<{ run: CheckRun; reused: boolean }> {
  const key = idempotencyKey?.trim() ? idempotencyKey.trim().slice(0, 200) : null;
  if (key) {
    const existing = getRunByKey(deal.id, key);
    if (existing) return { run: existing, reused: true };
  }
  const { input, lcVersionId } = buildCheckInput(deal);
  let reserved: CheckRun;
  try {
    reserved = insertRun({
      dealId: deal.id,
      idempotencyKey: key,
      inputVersionIds: input.documents.map((d) => d.versionId),
      lcVersionId,
      rulesVersion: RULES_VERSION,
      status: "running",
      createdBy: userId,
    });
  } catch (err) {
    // unique (deal, key) race: another request with the same key won
    if (key) {
      const existing = getRunByKey(deal.id, key);
      if (existing) return { run: existing, reused: true };
    }
    throw err;
  }
  try {
    const result = runChecks(input);
    const { terms } = lcState(deal.id);
    const aiSummary = await summarize(result, terms, deal.reportLanguage);
    const run = finishRun(reserved.id, { status: "done", result, aiSummary });
    markRunsStale(deal.id, run.id);
    return { run, reused: false };
  } catch (err) {
    const run = finishRun(reserved.id, { status: "error", error: err instanceof Error ? err.message.slice(0, 300) : "check failed" });
    return { run, reused: false };
  }
}
