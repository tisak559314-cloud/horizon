/**
 * "Плюсы / минусы" summary of a check run. The verdict is ALWAYS computed by code from the CheckResult;
 * Claude only words the headline / pros / cons / recommendations, grounded on the findings it is given.
 */
import type { AiSummary, CheckResult, DocType, Finding, LcTerms, Lang } from "@/lib/types";
import { aiEnabled, aiParse, modelName, UNTRUSTED_DATA_RULES } from "./client";
import { SummarySchema } from "./schemas";
import { L } from "./util";

const DOC_NAMES: Record<DocType, Record<Lang, string>> = {
  LC: { ru: "аккредитив", uz: "akkreditiv", en: "letter of credit" },
  LC_AMENDMENT: { ru: "изменение аккредитива", uz: "akkreditiv o'zgarishi", en: "LC amendment" },
  INVOICE: { ru: "коммерческий счёт (инвойс)", uz: "tijorat hisob-fakturasi (invoys)", en: "commercial invoice" },
  PACKING_LIST: { ru: "упаковочный лист", uz: "qadoqlash varaqasi", en: "packing list" },
  CMR: { ru: "CMR (накладная)", uz: "CMR (yuk xati)", en: "CMR consignment note" },
  CERT_ORIGIN: { ru: "сертификат происхождения", uz: "kelib chiqish sertifikati", en: "certificate of origin" },
  BILL_OF_LADING: { ru: "коносамент", uz: "konosament", en: "bill of lading" },
  AIR_WAYBILL: { ru: "авианакладная", uz: "aviayuk xati", en: "air waybill" },
  INSURANCE: { ru: "страховой документ", uz: "sug'urta hujjati", en: "insurance document" },
  INSPECTION: { ru: "сертификат инспекции", uz: "inspeksiya sertifikati", en: "inspection certificate" },
  OTHER: { ru: "прочий документ", uz: "boshqa hujjat", en: "other document" },
};

export function docTypeName(t: DocType, lang: Lang): string {
  return DOC_NAMES[t]?.[lang] ?? t;
}

const BANK_DECIDES: Record<Lang, string> = {
  ru: "Окончательное решение о соответствии документов принимает банк.",
  uz: "Hujjatlar muvofiqligi bo'yicha yakuniy qarorni bank qabul qiladi.",
  en: "The bank makes the final decision on documentary compliance.",
};

function isOpen(f: Finding): boolean {
  return f.status === "discrepancy" || f.status === "needs_review";
}

/** Deterministic verdict: blocked (missing documents / unaccepted amendment) > fix_needed (open items) > ready. */
export function computeVerdict(result: CheckResult): AiSummary["verdict"] {
  const pendingAmendment = result.findings.some((f) => f.ruleCode === "01" && isOpen(f));
  if (result.coverage.missing.length > 0 || pendingAmendment) return "blocked";
  if (result.findings.some(isOpen)) return "fix_needed";
  return "ready";
}

/** Pros never claim what only paper originals can show: the service sees a scan (D8). */
const PAPER_CLAIM = /подпис|печат|штамп|оригинал|отметк|завер|imzo|muhr|asl nusxa|belgi|tasdiq|signature|signed|stamp|seal|original|mark|authenticat/i;
export const MAX_PROS = 4;

/** Up to MAX_PROS short lines, no paper-only claims, no duplicates. */
export function cleanPros(pros: string[]): string[] {
  const out: string[] = [];
  for (const p of pros) {
    const t = p.trim();
    if (!t || PAPER_CLAIM.test(t) || out.includes(t)) continue;
    out.push(t);
    if (out.length === MAX_PROS) break;
  }
  return out;
}

function line(f: Finding): string {
  return f.message && f.message !== f.title ? `${f.title} — ${f.message}` : f.title;
}

/** Russian plural form: 1 расхождение, 2 расхождения, 5 расхождений (11–14 → many). */
export function ruPlural(n: number, one: string, few: string, many: string): string {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a >= 11 && a <= 14) return many;
  if (b === 1) return one;
  if (b >= 2 && b <= 4) return few;
  return many;
}

/** Natural headline for open items: «1 расхождение — исправьте до подачи в банк», «2 пункта нужно проверить вручную». */
export function fixHeadline(disc: number, review: number, lang: Lang): string {
  const ruDisc = `${disc} ${ruPlural(disc, "расхождение", "расхождения", "расхождений")}`;
  const ruRev = `${review} ${ruPlural(review, "пункт", "пункта", "пунктов")}`;
  const enDisc = `${disc} ${disc === 1 ? "discrepancy" : "discrepancies"}`;
  const enRev = `${review} ${review === 1 ? "item" : "items"}`;
  if (disc > 0 && review > 0)
    return L(lang, {
      ru: `${ruDisc} и ${ruRev} на проверку — исправьте до подачи в банк`,
      uz: `${disc} ta nomuvofiqlik va ${review} ta tekshiriladigan band — bankka topshirishdan oldin tuzating`,
      en: `${enDisc} and ${enRev} to review — fix before presenting to the bank`,
    });
  if (disc > 0)
    return L(lang, {
      ru: `${ruDisc} — исправьте до подачи в банк`,
      uz: `${disc} ta nomuvofiqlik — bankka topshirishdan oldin tuzating`,
      en: `${enDisc} — fix before presenting to the bank`,
    });
  return L(lang, {
    ru: `${ruRev} нужно проверить вручную`,
    uz: `${review} ta bandni qo'lda tekshirish kerak`,
    en: `${enRev} ${review === 1 ? "needs" : "need"} a manual check`,
  });
}

export function rulesSummary(result: CheckResult, terms: LcTerms | null, lang: Lang): AiSummary {
  const verdict = computeVerdict(result);
  const disc = result.findings.filter((f) => f.status === "discrepancy");
  const review = result.findings.filter((f) => f.status === "needs_review");
  const ok = result.findings.filter((f) => f.status === "ok");
  const missingNames = result.coverage.missing.map((t) => docTypeName(t, lang));
  const pendingAmendment = result.findings.some((f) => f.ruleCode === "01" && isOpen(f));

  let headline: string;
  if (verdict === "blocked") {
    headline = missingNames.length
      ? L(lang, {
          ru: `Подавать рано: не хватает документов — ${missingNames.join(", ")}`,
          uz: `Taqdim etishga hali erta: hujjatlar yetishmaydi — ${missingNames.join(", ")}`,
          en: `Not ready to present: missing documents — ${missingNames.join(", ")}`,
        })
      : L(lang, {
          ru: "Подавать рано: есть неподтверждённое изменение аккредитива",
          uz: "Taqdim etishga hali erta: akkreditivning tasdiqlanmagan o'zgarishi bor",
          en: "Not ready to present: an LC amendment is not yet accepted",
        });
  } else if (verdict === "fix_needed") {
    headline = fixHeadline(disc.length, review.length, lang);
  } else {
    headline = L(lang, {
      ru: "Можно подавать: расхождений нет",
      uz: "Topshirish mumkin: nomuvofiqliklar yo'q",
      en: "Ready to present: no discrepancies found",
    });
  }

  const pros: string[] = [];
  const presentCount = result.coverage.required.filter((r) => r.present).length;
  if (result.coverage.required.length && presentCount === result.coverage.required.length) {
    pros.push(L(lang, {
      ru: `Загружены все документы, которые требует аккредитив (${presentCount})`,
      uz: `Akkreditiv talab qiladigan barcha ${presentCount} ta hujjat yuklangan`,
      en: `All ${presentCount} documents required by the LC are uploaded`,
    }));
  }
  // One line per distinct title: rule 05 / 04 produce one finding per document with the same wording.
  // Rule 16 (signatures / stamps) is left out: the scan cannot prove the originals are signed.
  for (const title of new Set(ok.filter((f) => f.ruleCode !== "16").map((f) => f.title))) pros.push(title);
  if (!pros.length && terms?.lcNumber) {
    pros.push(L(lang, { ru: `Условия аккредитива ${terms.lcNumber} прочитаны`, uz: `${terms.lcNumber} akkreditiv shartlari o'qildi`, en: `Terms of LC ${terms.lcNumber} were read` }));
  }

  const cons: string[] = [];
  if (missingNames.length) {
    cons.push(L(lang, { ru: `Нет документов: ${missingNames.join(", ")}`, uz: `Hujjatlar yo'q: ${missingNames.join(", ")}`, en: `Missing documents: ${missingNames.join(", ")}` }));
  }
  for (const f of disc) cons.push(line(f));
  for (const f of review) cons.push(line(f));

  const recommendations: string[] = [];
  const seen = new Set<string>();
  const add = (s: string | null | undefined) => {
    if (s && !seen.has(s)) {
      seen.add(s);
      recommendations.push(s);
    }
  };
  if (missingNames.length) {
    add(L(lang, { ru: `Загрузите: ${missingNames.join(", ")}`, uz: `Yuklang: ${missingNames.join(", ")}`, en: `Upload: ${missingNames.join(", ")}` }));
  }
  if (pendingAmendment) {
    add(L(lang, {
      ru: "Примите или отклоните изменение аккредитива, затем повторите сверку",
      uz: "Akkreditiv o'zgarishini qabul qiling yoki rad eting, so'ng tekshiruvni takrorlang",
      en: "Accept or reject the LC amendment, then re-run the check",
    }));
  }
  for (const f of [...disc, ...review]) add(f.action);
  for (const m of result.coverage.manualChecks.slice(0, 3)) add(m);
  if (verdict !== "ready") {
    add(L(lang, {
      ru: "Не исправляйте цифры вручную в старом файле — загрузите новую версию документа и повторите сверку",
      uz: "Eski fayldagi raqamlarni qo'lda o'zgartirmang — hujjatning yangi versiyasini yuklang va tekshiruvni takrorlang",
      en: "Do not edit numbers in the old file — upload a new version of the document and re-run the check",
    }));
  } else {
    add(L(lang, {
      ru: "Проверьте оригиналы, подписи и отметки перевозчика перед подачей",
      uz: "Topshirishdan oldin asl nusxalar, imzolar va tashuvchi belgilarini tekshiring",
      en: "Check originals, signatures and carrier marks before presenting",
    }));
  }
  add(BANK_DECIDES[lang]);

  return { verdict, headline, pros: cleanPros(pros), cons, recommendations, generatedBy: "rules", model: null };
}

export async function summarizeFindings(opts: { result: CheckResult; terms: LcTerms | null; lang: Lang }): Promise<AiSummary> {
  const fallback = rulesSummary(opts.result, opts.terms, opts.lang);
  if (!aiEnabled()) return fallback;
  const langName = { ru: "Russian", uz: "Uzbek (Latin script)", en: "English" }[opts.lang];
  const open = opts.result.findings.filter(isOpen);
  const findings = opts.result.findings.map((f) => ({
    id: f.key,
    rule: f.ruleCode,
    status: f.status,
    severity: f.severity,
    title: f.title,
    message: f.message,
    action: f.action,
    documents: [...new Set(f.refs.map((r) => r.docLabel))],
    // exact numbers the wording must reuse (e.g. rule 15: the legal last day and the delay in days)
    ...(isOpen(f) ? { numbers: pickNumbers(f) } : {}),
  }));
  const payload = {
    verdict: fallback.verdict,
    summary: opts.result.summary,
    missingDocuments: opts.result.coverage.missing,
    manualChecks: opts.result.coverage.manualChecks,
    finalLine: opts.result.finalLine,
    lc: opts.terms ? { number: opts.terms.lcNumber, amount: opts.terms.amount, currency: opts.terms.currency, latestShipmentDate: opts.terms.latestShipmentDate, expiryDate: opts.terms.expiryDate } : null,
  };
  const system = [
    "You explain the result of an automated documentary-credit pre-check to an exporter's manager in plain, short language.",
    `Write in ${langName}. No jargon, no slogans. Each list item is one short sentence.`,
    "Ground every statement ONLY in the findings provided. Do not add new problems, numbers, legal references or bank conditions.",
    "The verdict is already decided by code — explain it, never contradict it. Never promise payment; the bank makes the final decision.",
    "pros: at most 4 short lines about what is in order. Do not repeat individual rule checks one by one — a table of matched rules is shown separately. Never claim that signatures, stamps, seals or originals are present: the service sees only a scan.",
    "cons: one item per open finding (status discrepancy or needs_review), none may be left out; put the finding id(s) in ids. Name the document and copy numbers, dates and day counts exactly as given (for a late presentation use lastPresentationDate and the day count from numbers). Missing documents also go to cons (ids: []).",
    "recommendations: concrete next steps (who does what), max 6.",
    "",
    UNTRUSTED_DATA_RULES,
  ].join("\n");
  const r = await aiParse({
    schema: SummarySchema,
    system,
    content: `<findings>\n${JSON.stringify(findings)}\n</findings>\n<terms>\n${JSON.stringify(payload)}\n</terms>\nWrite the summary.`,
    effort: "medium",
    lang: opts.lang,
    maxTokens: 8000,
  });
  if (!r.data) return fallback;
  return {
    verdict: fallback.verdict,
    headline: r.data.headline || fallback.headline,
    pros: cleanPros(r.data.pros),
    cons: ensureCons(r.data.cons, open, opts.result, opts.result.coverage.missing.length ? fallback.cons[0] ?? null : null),
    recommendations: r.data.recommendations.slice(0, 8),
    generatedBy: "ai",
    model: modelName(),
  };
}

function pickNumbers(f: Finding): Record<string, unknown> {
  const d = f.details ?? {};
  const out: Record<string, unknown> = {};
  for (const k of ["expected", "actual", "difference", "unit", "lastPresentationDate", "recommendedPresentationDate", "shipmentDate"]) {
    const v = (d as Record<string, unknown>)[k];
    if (v != null && (typeof v === "string" || typeof v === "number")) out[k] = v;
  }
  return out;
}

/**
 * CF-9: every open finding must appear in cons. The model's items are kept when they cite a real open finding (or are the
 * missing-documents line); any open finding no item cites gets the deterministic line from the rules summary.
 */
export function ensureCons(
  aiCons: Array<{ ids: string[]; text: string }>,
  open: Finding[],
  result: CheckResult,
  missingLine: string | null = null,
): string[] {
  const openKeys = new Set(open.map((f) => f.key));
  const covered = new Set<string>();
  const out: string[] = [];
  let generalKept = false;
  for (const c of aiCons) {
    const text = c.text.trim();
    if (!text) continue;
    const ids = c.ids.filter((id) => openKeys.has(id));
    if (ids.length) {
      ids.forEach((id) => covered.add(id));
      out.push(text);
    } else if (!c.ids.length && result.coverage.missing.length && !generalKept) {
      // the one "missing documents" line without ids
      generalKept = true;
      out.push(text);
    }
    // anything else cites no open finding and is dropped (it could be invented)
  }
  if (result.coverage.missing.length && !generalKept && missingLine) out.unshift(missingLine);
  for (const f of open) if (!covered.has(f.key)) out.push(line(f));
  return out;
}
