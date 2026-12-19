/**
 * runChecks — deterministic rule engine (rules 01–18), and diffRuns — compare two runs by finding key.
 */
import type { CheckResult, Finding, LcAmendment } from "../types";
import { type CheckInput, type Ctx, lcRef, mk } from "./context";
import { finalLine, pick, T } from "./messages";
import { RULES } from "./rules";
import { blockedRules, effectiveTerms } from "./terms";

const IGNORED_DOC_TYPES = new Set(["LC", "LC_AMENDMENT"]);

function versionLabel(input: CheckInput, applied: LcAmendment[]): string {
  const base = input.lcLabel || input.terms?.lcNumber || "LC";
  if (!applied.length) return `${base} (${pick(input.lang, { ru: "исходная редакция", uz: "asl tahrir", en: "original version" })})`;
  const nums = applied.map((a) => `№${a.number}`).join(", ");
  return `${base} (${pick(input.lang, { ru: `с изменением ${nums}`, uz: `${nums} o'zgartirish bilan`, en: `as amended ${nums}` })})`;
}

export function runChecks(input: CheckInput): CheckResult {
  const lang = input.lang ?? "ru";
  const eff = input.terms ? effectiveTerms(input.terms, input.amendments ?? []) : null;
  const sortedAm = [...(input.amendments ?? [])].sort((a, b) => a.number - b.number);
  const applied = eff ? sortedAm.filter((a) => eff.applied.includes(a.id)) : [];
  const docs = input.documents.filter((d) => !IGNORED_DOC_TYPES.has(d.docType));
  const ctx: Ctx = {
    input,
    lang,
    terms: eff?.terms ?? null,
    pending: eff?.pending ?? [],
    applied,
    rejected: sortedAm.filter((a) => a.status === "rejected"),
    lcVersionLabel: versionLabel(input, applied),
    docs,
    blocked: blockedRules(eff?.pending ?? []),
    manualChecks: [],
    notCovered: [],
    unreadable: false,
    factsById: new Map(docs.flatMap((d) => d.facts.map((f) => [f.id, f] as const))),
    required: [],
    missing: [],
  };

  const findings: Finding[] = [];
  for (const rule of RULES) {
    if (rule.needsLc && !ctx.terms) {
      findings.push(
        mk(rule.code, "nolc", {
          status: "needs_review",
          severity: rule.code === "01" ? "critical" : "major",
          title: T.noLcTitle(lang),
          message: T.noLc(lang),
          action: pick(lang, { ru: "Загрузите аккредитив (MT700 или PDF).", uz: "Akkreditivni yuklang (MT700 yoki PDF).", en: "Upload the letter of credit (MT700 or PDF)." }),
          responsible: "manager",
          details: { reason: "no_lc_terms" },
        }),
      );
      continue;
    }
    const block = rule.code !== "01" ? ctx.blocked.get(rule.code) : undefined;
    if (block) {
      const { amendment, fields } = block;
      findings.push(
        mk(rule.code, "blocked", {
          status: "needs_review",
          severity: "major",
          title: T.blockedByAmendment(lang, amendment.number),
          message: T.blockedMessage(lang, amendment.number, fields),
          action: T.blockedAction(lang),
          responsible: "manager",
          requirementQuote: amendment.text || null,
          details: { reason: "pending_amendment", amendmentId: amendment.id, amendmentNumber: amendment.number, fields },
          refs: fields.map((f) => ({
            ...lcRef(ctx, f, (amendment.changes as Record<string, unknown>)[f] as string | number | boolean | null ?? null, amendment.text || null),
            docType: "LC_AMENDMENT" as const,
            docLabel: `${input.lcLabel || "LC"} · №${amendment.number}`,
            documentVersionId: amendment.documentVersionId,
          })),
        }),
      );
      continue;
    }
    findings.push(...rule.run(ctx));
  }

  // unique keys (stable suffix on accidental duplicates)
  const seen = new Map<string, number>();
  for (const f of findings) {
    const n = seen.get(f.key) ?? 0;
    seen.set(f.key, n + 1);
    if (n > 0) {
      f.key = `${f.key}#${n + 1}`;
      f.id = `tmp:${f.key}`;
    }
  }

  // provenance flags: facts that were only extracted (not confirmed) and unconfirmed LC terms
  for (const f of findings) {
    const extracted = f.refs.some((r) => r.factId && ctx.factsById.get(r.factId)?.status === "extracted");
    const lcUnconfirmed = !input.lcConfirmed && f.refs.some((r) => r.docType === "LC");
    if (extracted || lcUnconfirmed) {
      f.details = { ...f.details, unconfirmed: true, ...(lcUnconfirmed ? { lcUnconfirmed: true } : {}) };
    }
  }

  if (ctx.terms) {
    for (const c of ctx.terms.additionalConditions) {
      if (c.kind === "other" || c.kind === "documents") {
        ctx.manualChecks.push(`${pick(lang, { ru: "Условие LC — проверьте вручную", uz: "LC sharti — qo'lda tekshiring", en: "LC condition — check manually" })}: «${c.text}»`);
      }
    }
    if (!input.lcConfirmed) {
      ctx.manualChecks.unshift(pick(lang, { ru: "Подтвердите извлечённые условия LC.", uz: "Ajratilgan LC shartlarini tasdiqlang.", en: "Confirm the extracted LC terms." }));
    }
  }

  const summary = { ok: 0, discrepancy: 0, needs_review: 0, not_applicable: 0 };
  for (const f of findings) summary[f.status]++;

  const notCovered = dedupeBy(ctx.notCovered, (x) => `${x.docType}|${x.reason}`);
  const requiredNotCovered = ctx.required.some((r) => notCovered.some((n) => n.docType === r.docType));
  const complete =
    !!ctx.terms && ctx.missing.length === 0 && !ctx.unreadable && ctx.pending.length === 0 && !requiredNotCovered && ctx.required.length > 0;

  return {
    findings,
    coverage: {
      required: ctx.required,
      missing: [...new Set(ctx.missing)],
      notCovered,
      manualChecks: [...new Set(ctx.manualChecks)],
      complete,
    },
    summary,
    finalLine: finalLine(lang, { discrepancy: summary.discrepancy, needs_review: summary.needs_review, missing: 0 }),
  };
}

function dedupeBy<T>(xs: T[], key: (x: T) => string): T[] {
  const m = new Map<string, T>();
  for (const x of xs) if (!m.has(key(x))) m.set(key(x), x);
  return [...m.values()];
}

const isOpen = (f: Finding) => f.status === "discrepancy" || f.status === "needs_review";

/** Compare runs by finding key: closed = open before and now ok / not_applicable / gone. */
export function diffRuns(prev: Finding[], next: Finding[]): { closed: Finding[]; opened: Finding[]; unchanged: Finding[] } {
  const prevOpen = new Map(prev.filter(isOpen).map((f) => [f.key, f]));
  const nextOpen = new Map(next.filter(isOpen).map((f) => [f.key, f]));
  const closed = [...prevOpen.values()].filter((f) => !nextOpen.has(f.key));
  const opened = [...nextOpen.values()].filter((f) => !prevOpen.has(f.key));
  const unchanged = [...nextOpen.values()].filter((f) => prevOpen.has(f.key));
  return { closed, opened, unchanged };
}
