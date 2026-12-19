/** Rules 03 (roles / party names) and 04 (reference numbers). */
import type { FieldKey, Finding } from "../../types";
import { normalizeParty, normalizeRef } from "../normalize";
import {
  type Ctx, type DocInput, type Sub, allRefs, docLabel, docsOf, factRef, fieldReview, findFact, hasFact, joinTexts, lcRef, mk, readText, requiredDocsOf, worst,
} from "../context";
import { fieldName, pick, T } from "../messages";

const PARTY_FIELDS: FieldKey[] = ["seller_name", "buyer_name", "consignee_name", "notify_party", "issuer_name"];

export function rule03(ctx: Ctx): Finding[] {
  const { lang } = ctx;
  const terms = ctx.terms!;
  const out: Finding[] = [];
  const invoices = docsOf(ctx, "INVOICE");

  const compare = (doc: DocInput, field: FieldKey, lcName: string | null, lcField: "beneficiary" | "applicant"): Sub => {
    const r = readText(doc, field);
    if (!r.ok) return { status: "needs_review", text: T.needsFieldCheck(lang, field, docLabel(doc)), refs: [factRef(doc, r.fact, field)], details: { reason: r.reason } };
    const refs = [factRef(doc, r.fact), lcRef(ctx, lcField, lcName)];
    if (!lcName) return { status: "needs_review", text: T.lcTermMissing(lang, lcField), refs };
    const a = normalizeParty(r.value);
    const b = normalizeParty(lcName);
    if (a.mixedScript)
      return {
        status: "needs_review",
        text: pick(lang, {
          ru: `«${r.value}» смешивает латиницу и кириллицу (например, «GmbН» с кириллической Н). Визуально совпадает с «${lcName}», но для банка это другие символы.`,
          uz: `«${r.value}» lotin va kirill harflarini aralashtiradi (masalan, kirillcha Н bilan «GmbН»). Ko'rinishdan «${lcName}» bilan bir xil, lekin bank uchun bu boshqa belgilar.`,
          en: `"${r.value}" mixes Latin and Cyrillic letters (e.g. "GmbН" with a Cyrillic Н). It looks like "${lcName}" but the characters differ.`,
        }),
        refs,
        details: { reason: "mixed_script" },
      };
    if (a.key === b.key)
      return {
        status: "ok",
        text: pick(lang, {
          ru: `${fieldName(field, lang)}: «${r.value}» = ${lcField === "beneficiary" ? "бенефициар" : "заявитель"} LC.`,
          uz: `${fieldName(field, lang)}: «${r.value}» = LC ${lcField === "beneficiary" ? "benefitsiari" : "ariza beruvchisi"}.`,
          en: `${fieldName(field, lang)}: "${r.value}" = LC ${lcField}.`,
        }),
        refs,
      };
    return {
      status: "discrepancy",
      text: pick(lang, {
        ru: `${fieldName(field, lang)} «${r.value}» не совпадает с ${lcField === "beneficiary" ? "бенефициаром" : "заявителем"} LC «${lcName}».`,
        uz: `${fieldName(field, lang)} «${r.value}» LC ${lcField === "beneficiary" ? "benefitsiari" : "ariza beruvchisi"} «${lcName}» bilan mos kelmaydi.`,
        en: `${fieldName(field, lang)} "${r.value}" does not match the LC ${lcField} "${lcName}".`,
      }),
      refs,
      details: { expected: lcName, actual: r.value },
    };
  };

  for (const inv of invoices) {
    const subs = [compare(inv, "seller_name", terms.beneficiary.name, "beneficiary"), compare(inv, "buyer_name", terms.applicant.name, "applicant")];
    const status = worst(subs);
    if (subs.some((s) => s.details?.reason && s.details.reason !== "mixed_script" && s.status === "needs_review")) ctx.unreadable = true;
    const consignees = ctx.docs
      .map((d) => ({ d, f: findFact(d, "consignee_name") }))
      .filter((x) => x.f && x.f.value)
      .map((x) => ({ doc: x.d.label, consignee: String(x.f!.value) }));
    out.push(
      mk("03", `INVOICE:${inv.documentKey}`, {
        status,
        severity: status === "discrepancy" ? "major" : status === "needs_review" ? "major" : "info",
        title:
          status === "ok"
            ? pick(lang, { ru: "Продавец и покупатель совпадают с LC", uz: "Sotuvchi va xaridor LC bilan mos", en: "Seller and buyer match the LC" })
            : status === "discrepancy"
              ? pick(lang, { ru: "Стороны не совпадают с LC", uz: "Tomonlar LC bilan mos emas", en: "Parties do not match the LC" })
              : pick(lang, { ru: "Проверьте написание сторон", uz: "Tomonlar yozilishini tekshiring", en: "Check party names" }),
        message:
          joinTexts(subs) +
          (consignees.length
            ? " " +
              pick(lang, {
                ru: "Получатель груза может быть иным лицом — это не ошибка.",
                uz: "Yuk oluvchi boshqa shaxs bo'lishi mumkin — bu xato emas.",
                en: "The consignee may be a different party — that is not an error.",
              })
            : ""),
        action:
          status === "ok"
            ? null
            : pick(lang, {
                ru: "Попросите составителя счёта привести наименование в точное соответствие с LC (тот же алфавит и правовая форма).",
                uz: "Hisob tuzuvchisidan nomni LC ga aniq moslashtirishni so'rang (bir xil alifbo va huquqiy shakl).",
                en: "Ask the invoice issuer to match the name exactly to the LC (same script and legal form).",
              }),
        responsible: status === "ok" ? null : "accountant",
        details: { consignees },
        refs: allRefs(subs),
        affected: status === "discrepancy" ? [inv.versionId] : [],
      }),
    );
  }

  // mixed scripts anywhere else
  for (const d of ctx.docs) {
    if (d.docType === "INVOICE") continue;
    const bad = PARTY_FIELDS.map((f) => findFact(d, f)).filter((f) => f && typeof f.value === "string" && normalizeParty(f.value).mixedScript);
    if (!bad.length) continue;
    out.push(
      mk("03", `${d.docType}:${d.documentKey}`, {
        status: "needs_review",
        severity: "major",
        title: pick(lang, { ru: "Смешанные алфавиты в названии", uz: "Nomda aralash alifbolar", en: "Mixed scripts in a name" }),
        message: pick(lang, {
          ru: `${docLabel(d)}: ${bad.map((f) => `«${f!.value}»`).join(", ")} содержит латиницу и кириллицу в одном слове. Проверьте написание.`,
          uz: `${docLabel(d)}: ${bad.map((f) => `«${f!.value}»`).join(", ")} bitta so'zda lotin va kirill harflarini o'z ichiga oladi. Yozilishini tekshiring.`,
          en: `${docLabel(d)}: ${bad.map((f) => `"${f!.value}"`).join(", ")} mixes Latin and Cyrillic in one word. Check the spelling.`,
        }),
        responsible: "issuer",
        details: { reason: "mixed_script" },
        refs: bad.map((f) => factRef(d, f)),
      }),
    );
  }

  if (!invoices.length) {
    out.push(
      mk("03", "INVOICE", {
        status: "not_applicable",
        title: pick(lang, { ru: "Нет счёта для сверки сторон", uz: "Tomonlarni solishtirish uchun hisob yo'q", en: "No invoice to compare parties" }),
        message: T.noDocs(lang, "INVOICE") + (requiredDocsOf(ctx, "INVOICE").length ? ` (${T.seeRule(lang, "02")})` : ""),
        details: { reason: "no_invoice" },
      }),
    );
  }
  return out;
}

export function rule04(ctx: Ctx): Finding[] {
  const { lang } = ctx;
  const out: Finding[] = [];
  const invoice = docsOf(ctx, "INVOICE")[0] ?? null;
  const required = ctx.terms?.requiredDocuments ?? [];

  const check = (doc: DocInput, kind: "invoice" | "lc", reqQuote: string | null) => {
    const field: FieldKey = kind === "invoice" ? "invoice_number_ref" : "lc_number_ref";
    const scope = `${doc.docType}:${doc.documentKey}:${kind}`;
    let expected: string | null;
    let expectedRef;
    if (kind === "invoice") {
      if (!invoice) {
        out.push(
          mk("04", scope, {
            status: "not_applicable",
            title: pick(lang, { ru: "Нет счёта для сверки номера", uz: "Raqamni solishtirish uchun hisob yo'q", en: "No invoice to compare the number" }),
            message: T.noDocs(lang, "INVOICE") + ` (${T.seeRule(lang, "02")})`,
            details: { reason: "no_invoice" },
          }),
        );
        return;
      }
      const inv = readText(invoice, "doc_number");
      if (!inv.ok) {
        out.push(fieldReview(ctx, "04", scope, invoice, inv, "doc_number"));
        return;
      }
      expected = inv.value;
      expectedRef = factRef(invoice, inv.fact);
    } else {
      expected = ctx.terms?.lcNumber ?? null;
      expectedRef = lcRef(ctx, "lcNumber", expected);
      if (!expected) {
        out.push(mk("04", scope, { status: "needs_review", title: T.noLcTitle(lang), message: T.lcTermMissing(lang, "lcNumber"), details: { reason: "no_lc_number" } }));
        return;
      }
    }
    const r = readText(doc, field);
    if (!r.ok) {
      out.push(fieldReview(ctx, "04", scope, doc, r, field, { requirementQuote: reqQuote, responsible: "issuer" }));
      return;
    }
    const refs = [factRef(doc, r.fact), expectedRef];
    if (normalizeRef(r.value) === normalizeRef(expected)) {
      out.push(
        mk("04", scope, {
          status: "ok",
          title: pick(lang, { ru: `${doc.label}: ссылка ${r.value} верна`, uz: `${doc.label}: ${r.value} havolasi to'g'ri`, en: `${doc.label}: reference ${r.value} is correct` }),
          message: pick(lang, {
            ru: `${docLabel(doc)} ссылается на ${kind === "invoice" ? "счёт" : "LC"} ${r.value} — совпадает.`,
            uz: `${docLabel(doc)} ${kind === "invoice" ? "hisob" : "LC"} ${r.value} ga havola qiladi — mos.`,
            en: `${docLabel(doc)} references ${kind === "invoice" ? "invoice" : "LC"} ${r.value} — matches.`,
          }),
          requirementQuote: reqQuote,
          refs,
        }),
      );
    } else {
      out.push(
        mk("04", scope, {
          status: "discrepancy",
          severity: "major",
          title: pick(lang, { ru: `${r.value} вместо ${expected}`, uz: `${expected} o'rniga ${r.value}`, en: `${r.value} instead of ${expected}` }),
          message: pick(lang, {
            ru: `В ${docLabel(doc)} указан номер «${r.value}», а ${kind === "invoice" ? `счёт — «${expected}»` : `номер LC — «${expected}»`}. Ведущие нули и символы сравниваются точно.`,
            uz: `${docLabel(doc)} da «${r.value}» raqami ko'rsatilgan, ${kind === "invoice" ? `hisob esa — «${expected}»` : `LC raqami esa — «${expected}»`}. Boshlang'ich nollar va belgilar aniq solishtiriladi.`,
            en: `${docLabel(doc)} shows "${r.value}", while ${kind === "invoice" ? `the invoice is "${expected}"` : `the LC number is "${expected}"`}. Leading zeros and characters are compared exactly.`,
          }),
          action: pick(lang, {
            ru: "Покажите оба фрагмента составителю документа и запросите исправленную версию.",
            uz: "Ikkala parchani hujjat tuzuvchisiga ko'rsating va tuzatilgan versiyani so'rang.",
            en: "Show both fragments to the document issuer and request a corrected version.",
          }),
          responsible: "issuer",
          requirementQuote: reqQuote,
          details: { expected, actual: r.value },
          refs,
          affected: [doc.versionId],
        }),
      );
    }
  };

  for (const d of ctx.docs) {
    if (d.docType !== "INVOICE") {
      const rq = required.find((rd) => rd.docType === d.docType && rd.mustReference.includes("invoice_number"));
      if (rq || hasFact(d, "invoice_number_ref")) check(d, "invoice", rq?.quote ?? rq?.description ?? null);
    }
    const rl = required.find((rd) => rd.docType === d.docType && rd.mustReference.includes("lc_number"));
    if (rl || hasFact(d, "lc_number_ref")) check(d, "lc", rl?.quote ?? rl?.description ?? null);
  }

  if (!out.length) {
    out.push(
      mk("04", "refs", {
        status: "not_applicable",
        title: pick(lang, { ru: "Ссылок для сверки нет", uz: "Solishtirish uchun havolalar yo'q", en: "No references to compare" }),
        message: pick(lang, {
          ru: "Ни LC, ни документы не содержат ссылок на номер счёта или LC.",
          uz: "Na LC, na hujjatlar hisob yoki LC raqamiga havolani o'z ichiga olmaydi.",
          en: "Neither the LC nor the documents contain invoice or LC number references.",
        }),
        details: { reason: "no_references" },
      }),
    );
  }
  return out;
}
