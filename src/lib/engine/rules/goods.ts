/** Rules 05 (goods description) and 06 (currency). */
import type { Finding } from "../../types";
import { currencyCode, tokens } from "../normalize";
import { type Ctx, type DocInput, docLabel, docsOf, factRef, fieldReview, findFact, itemKeys, lcRef, mk, readText } from "../context";
import { pick, T } from "../messages";

const STOP = new Set([
  "of", "the", "and", "in", "for", "made", "with", "goods", "as", "per", "to", "a", "an", "from", "on", "by", "at", "or",
  "contract", "proforma", "invoice", "no", "dated", "item", "items", "quantity", "description", "according",
  "и", "из", "для", "по", "в", "на", "va", "uchun",
]);

function prep(text: string): string {
  return text.toLowerCase().replace(/\bt\s*[-–]?\s*shirt/g, "tshirt").replace(/\bt-shirt/g, "tshirt");
}

/** Composition markers: "100%cotton", "90%cotton", "90/10". */
export function composition(text: string): string[] {
  const s = prep(text);
  const out = new Set<string>();
  for (const m of s.matchAll(/(\d{1,3}(?:[.,]\d+)?)\s*%\s*([a-zа-яё]+)/g)) out.add(`${m[1]}%${m[2].replace(/s$/, "")}`);
  for (const m of s.matchAll(/\b(\d{1,3})\s*\/\s*(\d{1,3})\b/g)) out.add(`${m[1]}/${m[2]}`);
  return [...out];
}

export function significantTokens(text: string): string[] {
  return [...new Set(tokens(prep(text)).map((t) => t.replace(/-/g, "")).filter((t) => t && !STOP.has(t) && !/\d/.test(t)))];
}

function docGoods(doc: DocInput): { text: string | null; fact: ReturnType<typeof findFact>; read: ReturnType<typeof readText> | null } {
  const r = readText(doc, "goods_description");
  if (r.ok) return { text: r.value, fact: r.fact, read: r };
  const items = itemKeys(doc)
    .map((k) => findFact(doc, "item.description", k))
    .filter((f) => f && f.status !== "unreadable" && f.status !== "missing" && f.value);
  if (items.length) return { text: items.map((f) => String(f!.value)).join("; "), fact: items[0], read: null };
  return { text: null, fact: r.fact, read: r };
}

export function rule05(ctx: Ctx): Finding[] {
  const { lang } = ctx;
  const lcGoods = ctx.terms!.goodsDescription;
  const out: Finding[] = [];
  if (!lcGoods) {
    return [mk("05", "LC", { status: "needs_review", title: T.noLcTitle(lang), message: T.lcTermMissing(lang, "goodsDescription"), details: { reason: "no_lc_goods" } })];
  }
  const lcTok = significantTokens(lcGoods);
  const lcComp = composition(lcGoods);
  const lcR = lcRef(ctx, "goodsDescription", lcGoods);

  for (const d of ctx.docs) {
    const isInvoice = d.docType === "INVOICE";
    const g = docGoods(d);
    const scope = `${d.docType}:${d.documentKey}`;
    if (!g.text) {
      if (isInvoice) out.push(fieldReview(ctx, "05", scope, d, g.read as never, "goods_description", { refs: [factRef(d, g.fact, "goods_description"), lcR] }));
      continue;
    }
    const docTok = new Set(significantTokens(g.text));
    const covered = lcTok.filter((t) => docTok.has(t));
    const coverage = lcTok.length ? covered.length / lcTok.length : 1;
    const docComp = composition(g.text);
    const conflict = lcComp.length > 0 && docComp.length > 0 && docComp.some((c) => !lcComp.includes(c));
    const refs = [factRef(d, g.fact), lcR];
    const details = { expected: lcGoods, actual: g.text, coverage: Math.round(coverage * 100) / 100 };

    if (conflict) {
      out.push(
        mk("05", scope, {
          status: "discrepancy",
          severity: "major",
          title: pick(lang, { ru: "Состав товара противоречит LC", uz: "Tovar tarkibi LC ga zid", en: "Goods composition conflicts with the LC" }),
          message: pick(lang, {
            ru: `${docLabel(d)}: «${g.text}», в LC: «${lcGoods}». Составы ${docComp.join(", ")} и ${lcComp.join(", ")} противоречат друг другу.`,
            uz: `${docLabel(d)}: «${g.text}», LC da: «${lcGoods}». ${docComp.join(", ")} va ${lcComp.join(", ")} tarkiblari bir-biriga zid.`,
            en: `${docLabel(d)}: "${g.text}", LC: "${lcGoods}". Compositions ${docComp.join(", ")} and ${lcComp.join(", ")} conflict.`,
          }),
          action: pick(lang, {
            ru: "Уточните фактический состав у производства. Если товар соответствует LC — запросите исправленный документ; если нет — обсудите с покупателем изменение LC.",
            uz: "Haqiqiy tarkibni ishlab chiqarishdan aniqlang. Tovar LC ga mos bo'lsa — tuzatilgan hujjatni so'rang; bo'lmasa — xaridor bilan LC o'zgartirishini muhokama qiling.",
            en: "Confirm the actual composition with production. If goods match the LC, request a corrected document; otherwise discuss an LC amendment with the buyer.",
          }),
          responsible: "manager",
          requirementQuote: lcGoods,
          details,
          refs,
          affected: [d.versionId],
        }),
      );
    } else if (coverage >= 1 || (!isInvoice && coverage > 0)) {
      out.push(
        mk("05", scope, {
          status: "ok",
          title: pick(lang, { ru: "Описание товара соответствует LC", uz: "Tovar tavsifi LC ga mos", en: "Goods description corresponds to the LC" }),
          message: isInvoice
            ? pick(lang, {
                ru: `Счёт: «${g.text}» соответствует описанию LC «${lcGoods}» (ст. 18(c) UCP 600).`,
                uz: `Hisob: «${g.text}» LC tavsifi «${lcGoods}» ga mos (UCP 600 18(c)).`,
                en: `Invoice: "${g.text}" corresponds to the LC description "${lcGoods}" (UCP 600 art. 18(c)).`,
              })
            : pick(lang, {
                ru: `${docLabel(d)}: «${g.text}» — общее описание, не противоречит LC.`,
                uz: `${docLabel(d)}: «${g.text}» — umumiy tavsif, LC ga zid emas.`,
                en: `${docLabel(d)}: "${g.text}" — general terms not conflicting with the LC.`,
              }),
          requirementQuote: lcGoods,
          details,
          refs,
        }),
      );
    } else if (coverage > 0 || !isInvoice) {
      out.push(
        mk("05", scope, {
          status: "needs_review",
          severity: "minor",
          title: pick(lang, { ru: "Описание товара — слабое совпадение", uz: "Tovar tavsifi — zaif moslik", en: "Goods description — weak match" }),
          message: pick(lang, {
            ru: `${docLabel(d)}: «${g.text}». В LC: «${lcGoods}». Совпала только часть ключевых слов (${covered.join(", ") || "—"}). Проверьте соответствие вручную.`,
            uz: `${docLabel(d)}: «${g.text}». LC da: «${lcGoods}». Kalit so'zlarning faqat bir qismi mos keldi (${covered.join(", ") || "—"}). Qo'lda tekshiring.`,
            en: `${docLabel(d)}: "${g.text}". LC: "${lcGoods}". Only some key words match (${covered.join(", ") || "—"}). Check manually.`,
          }),
          responsible: "specialist",
          requirementQuote: lcGoods,
          details: { ...details, reason: "weak_overlap" },
          refs,
        }),
      );
    } else {
      out.push(
        mk("05", scope, {
          status: "discrepancy",
          severity: "major",
          title: pick(lang, { ru: "Описание в счёте не соответствует LC", uz: "Hisobdagi tavsif LC ga mos emas", en: "Invoice description does not correspond to the LC" }),
          message: pick(lang, {
            ru: `Счёт: «${g.text}», LC: «${lcGoods}». Описание товара в счёте должно соответствовать LC (ст. 18(c) UCP 600).`,
            uz: `Hisob: «${g.text}», LC: «${lcGoods}». Hisobdagi tovar tavsifi LC ga mos bo'lishi kerak (UCP 600 18(c)).`,
            en: `Invoice: "${g.text}", LC: "${lcGoods}". The invoice description must correspond to the LC (UCP 600 art. 18(c)).`,
          }),
          action: pick(lang, {
            ru: "Перепишите описание товара в счёте дословно по LC.",
            uz: "Hisobdagi tovar tavsifini LC bo'yicha so'zma-so'z qayta yozing.",
            en: "Restate the goods description in the invoice word for word as in the LC.",
          }),
          responsible: "accountant",
          requirementQuote: lcGoods,
          details,
          refs,
          affected: [d.versionId],
        }),
      );
    }
  }
  if (!out.length) {
    out.push(mk("05", "docs", { status: "not_applicable", title: pick(lang, { ru: "Нет описаний товара", uz: "Tovar tavsiflari yo'q", en: "No goods descriptions" }), message: T.noDocs(lang, "goods"), details: { reason: "no_goods_fields" } }));
  }
  return out;
}

export function rule06(ctx: Ctx): Finding[] {
  const { lang } = ctx;
  const lcCur = ctx.terms!.currency;
  const out: Finding[] = [];
  if (!lcCur) return [mk("06", "LC", { status: "needs_review", title: T.noLcTitle(lang), message: T.lcTermMissing(lang, "currency"), details: { reason: "no_lc_currency" } })];
  const lcR = lcRef(ctx, "currency", lcCur);
  for (const d of ctx.docs) {
    const monetary = d.docType === "INVOICE" || d.facts.some((f) => f.valueType === "money" || f.field === "currency");
    if (!monetary) continue;
    const scope = `${d.docType}:${d.documentKey}`;
    const r = readText(d, "currency");
    if (!r.ok) {
      out.push(fieldReview(ctx, "06", scope, d, r, "currency", { refs: [factRef(d, r.fact, "currency"), lcR] }));
      continue;
    }
    const c = currencyCode(r.value);
    const refs = [factRef(d, r.fact), lcR];
    if (!c.code) {
      out.push(
        mk("06", scope, {
          status: "needs_review",
          severity: "major",
          title: pick(lang, { ru: "Валюта неоднозначна", uz: "Valyuta noaniq", en: "Currency is ambiguous" }),
          message: pick(lang, {
            ru: `${docLabel(d)}: «${r.value}». Символ $ без кода не определяет валюту (USD, CAD, AUD…). В LC — ${lcCur}.`,
            uz: `${docLabel(d)}: «${r.value}». Kodsiz $ belgisi valyutani aniqlamaydi (USD, CAD, AUD…). LC da — ${lcCur}.`,
            en: `${docLabel(d)}: "${r.value}". A $ sign without a code does not identify the currency (USD, CAD, AUD…). LC: ${lcCur}.`,
          }),
          action: pick(lang, { ru: `Укажите в документе код валюты ${lcCur}.`, uz: `Hujjatda ${lcCur} valyuta kodini ko'rsating.`, en: `State the currency code ${lcCur} in the document.` }),
          responsible: "accountant",
          details: { reason: "ambiguous_currency", expected: lcCur, actual: r.value },
          refs,
        }),
      );
    } else if (c.code !== lcCur.toUpperCase()) {
      out.push(
        mk("06", scope, {
          status: "discrepancy",
          severity: "critical",
          title: pick(lang, { ru: `${c.code} вместо ${lcCur}`, uz: `${lcCur} o'rniga ${c.code}`, en: `${c.code} instead of ${lcCur}` }),
          message: pick(lang, {
            ru: `${docLabel(d)} выставлен в ${c.code}, LC — в ${lcCur}. Автоматическая конвертация не выполняется.`,
            uz: `${docLabel(d)} ${c.code} da, LC esa ${lcCur} da. Avtomatik konvertatsiya qilinmaydi.`,
            en: `${docLabel(d)} is in ${c.code}, the LC is in ${lcCur}. No automatic conversion is made.`,
          }),
          action: pick(lang, { ru: `Перевыпустите документ в валюте LC (${lcCur}).`, uz: `Hujjatni LC valyutasida (${lcCur}) qayta chiqaring.`, en: `Re-issue the document in the LC currency (${lcCur}).` }),
          responsible: "accountant",
          details: { expected: lcCur, actual: c.code },
          refs,
          affected: [d.versionId],
        }),
      );
    } else {
      out.push(
        mk("06", scope, {
          status: "ok",
          title: pick(lang, { ru: `Валюта ${lcCur} совпадает`, uz: `${lcCur} valyutasi mos`, en: `Currency ${lcCur} matches` }),
          message: pick(lang, { ru: `${docLabel(d)}: ${c.code} = LC ${lcCur}.`, uz: `${docLabel(d)}: ${c.code} = LC ${lcCur}.`, en: `${docLabel(d)}: ${c.code} = LC ${lcCur}.` }),
          refs,
        }),
      );
    }
  }
  if (!docsOf(ctx, "INVOICE").length && !out.length) {
    out.push(mk("06", "docs", { status: "not_applicable", title: pick(lang, { ru: "Нет денежных документов", uz: "Pul hujjatlari yo'q", en: "No monetary documents" }), message: T.noDocs(lang, "INVOICE"), details: { reason: "no_monetary_docs" } }));
  }
  return out;
}
