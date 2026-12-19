/** Rules 07 (value: price × qty), 08 (LC amount limit), 09 (quantity tolerances). */
import Decimal from "decimal.js";
import type { FieldKey, Finding, FindingRef } from "../../types";
import { currencyCode } from "../normalize";
import {
  type Ctx, type DocInput, type Read, docLabel, docsOf, factRef, fieldReview, findFact, itemKeys, lcRef, mk, notOnDocument, readNum, readText,
} from "../context";
import { fmtMoney, fmtNum, pick, T } from "../messages";

/* ───────────── 07 ───────────── */

export function rule07(ctx: Ctx): Finding[] {
  const { lang } = ctx;
  const out: Finding[] = [];
  const invoices = docsOf(ctx, "INVOICE");
  for (const inv of invoices) {
    const scope = `INVOICE:${inv.documentKey}`;
    const cur = readText(inv, "currency");
    const ccy = cur.ok ? (currencyCode(cur.value).code ?? cur.value) : (ctx.terms?.currency ?? "");
    const refs: FindingRef[] = [];
    const fail = (r: Read<number>, field: FieldKey) => fieldReview(ctx, "07", scope, inv, r as never, field, { responsible: "accountant" });

    const lines = itemKeys(inv).filter((k) => findFact(inv, "item.quantity", k) || findFact(inv, "item.unit_price", k) || findFact(inv, "item.amount", k));
    let sumLines = new Decimal(0);
    const lineErrors: string[] = [];
    const lineDetails: Array<Record<string, unknown>> = [];
    let failed: Finding | null = null;
    const prices: Array<{ price: number; fact: FindingRef }> = [];

    if (lines.length) {
      for (const k of lines) {
        const q = readNum(inv, "item.quantity", k);
        if (!q.ok) { failed = fail(q, "item.quantity"); break; }
        const p = readNum(inv, "item.unit_price", k);
        if (!p.ok) { failed = fail(p, "item.unit_price"); break; }
        const a = readNum(inv, "item.amount", k);
        if (!a.ok) { failed = fail(a, "item.amount"); break; }
        const computed = new Decimal(q.value).times(p.value);
        prices.push({ price: p.value, fact: factRef(inv, p.fact) });
        lineDetails.push({ itemKey: k, quantity: q.value, unitPrice: p.value, amount: a.value, computed: computed.toNumber() });
        if (!computed.eq(a.value)) {
          lineErrors.push(
            pick(lang, {
              ru: `Строка ${k}: ${fmtNum(q.value, lang)} × ${fmtNum(p.value, lang)} = ${fmtNum(computed.toNumber(), lang)}, указано ${fmtNum(a.value, lang)}.`,
              uz: `${k}-qator: ${fmtNum(q.value, lang)} × ${fmtNum(p.value, lang)} = ${fmtNum(computed.toNumber(), lang)}, ko'rsatilgan ${fmtNum(a.value, lang)}.`,
              en: `Line ${k}: ${fmtNum(q.value, lang)} × ${fmtNum(p.value, lang)} = ${fmtNum(computed.toNumber(), lang)}, stated ${fmtNum(a.value, lang)}.`,
            }),
          );
          refs.push(factRef(inv, q.fact), factRef(inv, p.fact), factRef(inv, a.fact));
        }
        sumLines = sumLines.plus(a.value);
      }
    } else {
      const q = readNum(inv, "total_quantity");
      if (!q.ok) failed = fail(q, "total_quantity");
      else {
        const p = readNum(inv, "unit_price");
        if (!p.ok) failed = fail(p, "unit_price");
        else {
          sumLines = new Decimal(q.value).times(p.value);
          prices.push({ price: p.value, fact: factRef(inv, p.fact) });
          refs.push(factRef(inv, q.fact), factRef(inv, p.fact));
        }
      }
    }
    if (failed) {
      out.push(failed);
      continue;
    }
    const total = readNum(inv, "total_amount");
    if (!total.ok) {
      out.push(fail(total, "total_amount"));
      continue;
    }
    let discount = new Decimal(0);
    let charges = new Decimal(0);
    for (const [field, set] of [["discount_amount", (v: number) => (discount = new Decimal(v))], ["charges_amount", (v: number) => (charges = new Decimal(v))]] as const) {
      const r = readNum(inv, field);
      if (r.ok) set(r.value);
      else if (!notOnDocument(r)) {
        failed = fail(r, field);
        break;
      }
    }
    if (failed) {
      out.push(failed);
      continue;
    }
    const expectedTotal = sumLines.minus(discount).plus(charges);
    const diff = new Decimal(total.value).minus(expectedTotal);
    const totalRef = factRef(inv, total.fact);

    // unit price vs LC
    const lcPrice = ctx.terms?.unitPrice ?? null;
    const priceErr = lcPrice != null ? prices.find((p) => !new Decimal(p.price).eq(lcPrice)) : undefined;

    if (!lineErrors.length && diff.isZero() && !priceErr) {
      const explained = !discount.isZero() || !charges.isZero();
      out.push(
        mk("07", scope, {
          status: "ok",
          title: pick(lang, { ru: "Цена × количество = сумма", uz: "Narx × miqdor = summa", en: "Price × quantity = amount" }),
          message:
            pick(lang, {
              ru: `${docLabel(inv)}: сумма по строкам ${fmtMoney(sumLines.toNumber(), ccy, lang)} = итог ${fmtMoney(total.value, ccy, lang)}.`,
              uz: `${docLabel(inv)}: qatorlar bo'yicha summa ${fmtMoney(sumLines.toNumber(), ccy, lang)} = jami ${fmtMoney(total.value, ccy, lang)}.`,
              en: `${docLabel(inv)}: line total ${fmtMoney(sumLines.toNumber(), ccy, lang)} = invoice total ${fmtMoney(total.value, ccy, lang)}.`,
            }) +
            (explained
              ? " " +
                pick(lang, {
                  ru: `Учтены скидка ${fmtMoney(discount.toNumber(), ccy, lang)} и сборы ${fmtMoney(charges.toNumber(), ccy, lang)}.`,
                  uz: `Chegirma ${fmtMoney(discount.toNumber(), ccy, lang)} va yig'imlar ${fmtMoney(charges.toNumber(), ccy, lang)} hisobga olindi.`,
                  en: `Discount ${fmtMoney(discount.toNumber(), ccy, lang)} and charges ${fmtMoney(charges.toNumber(), ccy, lang)} taken into account.`,
                })
              : ""),
          details: { expected: expectedTotal.toNumber(), actual: total.value, computed: sumLines.toNumber(), difference: 0, unit: ccy, lines: lineDetails },
          refs: [totalRef, ...refs],
        }),
      );
      continue;
    }
    const msgs = [...lineErrors];
    if (!diff.isZero()) {
      msgs.push(
        pick(lang, {
          ru: `По строкам ${fmtMoney(sumLines.toNumber(), ccy, lang)}${discount.isZero() && charges.isZero() ? "" : ` с учётом скидок и сборов ${fmtMoney(expectedTotal.toNumber(), ccy, lang)}`}, а итог счёта ${fmtMoney(total.value, ccy, lang)}: необъяснённая разница ${fmtMoney(diff.toNumber(), ccy, lang)}.`,
          uz: `Qatorlar bo'yicha ${fmtMoney(sumLines.toNumber(), ccy, lang)}${discount.isZero() && charges.isZero() ? "" : `, chegirma va yig'imlar bilan ${fmtMoney(expectedTotal.toNumber(), ccy, lang)}`}, hisob jami esa ${fmtMoney(total.value, ccy, lang)}: tushuntirilmagan farq ${fmtMoney(diff.toNumber(), ccy, lang)}.`,
          en: `Lines give ${fmtMoney(sumLines.toNumber(), ccy, lang)}${discount.isZero() && charges.isZero() ? "" : `, after discounts and charges ${fmtMoney(expectedTotal.toNumber(), ccy, lang)}`}, but the invoice total is ${fmtMoney(total.value, ccy, lang)}: unexplained difference ${fmtMoney(diff.toNumber(), ccy, lang)}.`,
        }),
      );
    }
    if (priceErr) {
      msgs.push(
        pick(lang, {
          ru: `Цена ${fmtNum(priceErr.price, lang)} отличается от цены в LC ${fmtNum(lcPrice, lang)}.`,
          uz: `Narx ${fmtNum(priceErr.price, lang)} LC dagi narx ${fmtNum(lcPrice, lang)} dan farq qiladi.`,
          en: `Price ${fmtNum(priceErr.price, lang)} differs from the LC price ${fmtNum(lcPrice, lang)}.`,
        }),
      );
      refs.push(priceErr.fact, lcRef(ctx, "unitPrice", lcPrice));
    }
    out.push(
      mk("07", scope, {
        status: "discrepancy",
        severity: "major",
        title: !diff.isZero()
          ? pick(lang, {
              ru: `Разница в сумме ${fmtMoney(diff.abs().toNumber(), ccy, lang)}`,
              uz: `Summada farq ${fmtMoney(diff.abs().toNumber(), ccy, lang)}`,
              en: `Amount difference ${fmtMoney(diff.abs().toNumber(), ccy, lang)}`,
            })
          : priceErr && !lineErrors.length
            ? pick(lang, { ru: "Цена не совпадает с LC", uz: "Narx LC bilan mos emas", en: "Price differs from the LC" })
            : pick(lang, { ru: "Ошибка в строке счёта", uz: "Hisob qatorida xato", en: "Error in an invoice line" }),
        message: msgs.join(" "),
        action: pick(lang, {
          ru: "Проверьте, нет ли согласованной скидки или сбора. Если нет — запросите у бухгалтерии исправленный счёт. Числа автоматически не меняются.",
          uz: "Kelishilgan chegirma yoki yig'im yo'qligini tekshiring. Bo'lmasa — buxgalteriyadan tuzatilgan hisobni so'rang. Raqamlar avtomatik o'zgartirilmaydi.",
          en: "Check for an agreed discount or charge. If none, ask accounting for a corrected invoice. Numbers are never changed automatically.",
        }),
        responsible: "accountant",
        details: {
          expected: expectedTotal.toNumber(),
          actual: total.value,
          computed: sumLines.toNumber(),
          difference: diff.toNumber(),
          unit: ccy,
          lines: lineDetails,
        },
        refs: [totalRef, ...refs],
        affected: [inv.versionId],
      }),
    );
  }
  if (!invoices.length) {
    out.push(mk("07", "INVOICE", { status: "not_applicable", title: pick(lang, { ru: "Нет счёта", uz: "Hisob yo'q", en: "No invoice" }), message: T.noDocs(lang, "INVOICE"), details: { reason: "no_invoice" } }));
  }
  return out;
}

/* ───────────── 08 ───────────── */

export function rule08(ctx: Ctx): Finding[] {
  const { lang } = ctx;
  const t = ctx.terms!;
  const invoices = docsOf(ctx, "INVOICE");
  if (!invoices.length) {
    return [mk("08", "drawing", { status: "not_applicable", title: pick(lang, { ru: "Нет счёта", uz: "Hisob yo'q", en: "No invoice" }), message: T.noDocs(lang, "INVOICE"), details: { reason: "no_invoice" } })];
  }
  if (t.amount == null) return [mk("08", "drawing", { status: "needs_review", title: T.noLcTitle(lang), message: T.lcTermMissing(lang, "amount"), details: { reason: "no_lc_amount" } })];
  let sum = new Decimal(0);
  const refs: FindingRef[] = [];
  for (const inv of invoices) {
    const r = readNum(inv, "total_amount");
    if (!r.ok) return [fieldReview(ctx, "08", "drawing", inv, r, "total_amount", { responsible: "accountant" })];
    const c = readText(inv, "currency");
    const code = c.ok ? currencyCode(c.value).code : null;
    if (t.currency && code && code !== t.currency.toUpperCase()) {
      return [
        mk("08", "drawing", {
          status: "not_applicable",
          title: pick(lang, { ru: "Сравнение невозможно: другая валюта", uz: "Solishtirib bo'lmaydi: boshqa valyuta", en: "Cannot compare: different currency" }),
          message: pick(lang, {
            ru: `Счёт в ${code}, LC в ${t.currency} — лимит не сравнивается без конвертации (${T.seeRule(lang, "06")}).`,
            uz: `Hisob ${code} da, LC ${t.currency} da — limit konvertatsiyasiz solishtirilmaydi (${T.seeRule(lang, "06")}).`,
            en: `Invoice in ${code}, LC in ${t.currency} — the limit is not compared without conversion (${T.seeRule(lang, "06")}).`,
          }),
          details: { reason: "currency_mismatch" },
        }),
      ];
    }
    sum = sum.plus(r.value);
    refs.push(factRef(inv, r.fact));
  }
  const plus = t.amountTolerancePct?.plus ?? (t.amountQualifier === "about" ? 10 : 0);
  const drawn = t.previouslyDrawnAmount ?? 0;
  const max = new Decimal(t.amount).times(new Decimal(100).plus(plus)).div(100);
  const available = max.minus(drawn);
  const ccy = t.currency ?? "";
  refs.push(lcRef(ctx, "amount", t.amount));
  const formula = plus || drawn
    ? `${fmtMoney(t.amount, ccy, lang)}${plus ? ` × (1 + ${plus}%)` : ""}${drawn ? ` − ${fmtMoney(drawn, ccy, lang)}` : ""} = ${fmtMoney(available.toNumber(), ccy, lang)}`
    : fmtMoney(available.toNumber(), ccy, lang);
  const details = { expected: available.toNumber(), actual: sum.toNumber(), unit: ccy, tolerancePct: plus, previouslyDrawn: drawn, formula };
  if (sum.gt(available)) {
    const over = sum.minus(available);
    return [
      mk("08", "drawing", {
        status: "discrepancy",
        severity: "critical",
        title: pick(lang, { ru: `Превышение лимита на ${fmtMoney(over.toNumber(), ccy, lang)}`, uz: `Limitdan ${fmtMoney(over.toNumber(), ccy, lang)} oshib ketdi`, en: `Over the LC limit by ${fmtMoney(over.toNumber(), ccy, lang)}` }),
        message: pick(lang, {
          ru: `Требуется ${fmtMoney(sum.toNumber(), ccy, lang)}, доступно ${formula}.`,
          uz: `${fmtMoney(sum.toNumber(), ccy, lang)} talab qilinadi, mavjud: ${formula}.`,
          en: `Drawing ${fmtMoney(sum.toNumber(), ccy, lang)}, available ${formula}.`,
        }),
        action: pick(lang, {
          ru: "Сверьте доступный остаток LC с банком; счёт не должен превышать остаток.",
          uz: "LC mavjud qoldig'ini bank bilan solishtiring; hisob qoldiqdan oshmasligi kerak.",
          en: "Confirm the available LC balance with the bank; the invoice must not exceed it.",
        }),
        responsible: "accountant",
        details: { ...details, difference: over.toNumber() },
        refs,
        affected: invoices.map((i) => i.versionId),
      }),
    ];
  }
  return [
    mk("08", "drawing", {
      status: "ok",
      title: pick(lang, { ru: "Сумма в пределах LC", uz: "Summa LC doirasida", en: "Within the LC amount" }),
      message: pick(lang, {
        ru: `${fmtMoney(sum.toNumber(), ccy, lang)} ≤ ${formula}.`,
        uz: `${fmtMoney(sum.toNumber(), ccy, lang)} ≤ ${formula}.`,
        en: `${fmtMoney(sum.toNumber(), ccy, lang)} ≤ ${formula}.`,
      }),
      details: { ...details, difference: 0 },
      refs,
    }),
  ];
}

/* ───────────── 09 ───────────── */

const COUNTABLE = new Set(["PCS", "PC", "PIECE", "PIECES", "CTN", "CARTON", "CARTONS", "SET", "SETS", "PAIR", "PAIRS", "UNIT", "UNITS", "EA", "BOX", "BOXES", "BAG", "BAGS", "ROLL", "ROLLS", "DOZ", "ШТ", "DONA"]);

export function normUnit(u: string | null | undefined): string | null {
  if (!u) return null;
  const s = u.trim().toUpperCase().replace(/\.$/, "");
  if (["PCS", "PC", "PIECE", "PIECES", "ШТ", "DONA", "NOS", "NO"].includes(s)) return "PCS";
  if (["CTN", "CTNS", "CARTON", "CARTONS", "КОР"].includes(s)) return "CTN";
  if (["KG", "KGS", "КГ"].includes(s)) return "KG";
  return s;
}

function quantityOf(doc: DocInput): Read<number> {
  const r = readNum(doc, "total_quantity");
  if (r.ok || r.reason !== "absent") return r;
  const keys = itemKeys(doc).filter((k) => findFact(doc, "item.quantity", k));
  if (!keys.length) return r;
  let s = new Decimal(0);
  let last: Read<number> = r;
  for (const k of keys) {
    last = readNum(doc, "item.quantity", k);
    if (!last.ok) return last;
    s = s.plus(last.value);
  }
  return last.ok ? { ok: true, value: s.toNumber(), fact: last.fact } : last;
}

export function rule09(ctx: Ctx): Finding[] {
  const { lang } = ctx;
  const t = ctx.terms!;
  const out: Finding[] = [];
  if (t.quantity == null) {
    return [
      mk("09", "LC", {
        status: "not_applicable",
        title: pick(lang, { ru: "Количество в LC не указано", uz: "LC da miqdor ko'rsatilmagan", en: "No quantity in the LC" }),
        message: pick(lang, { ru: "LC не устанавливает количество — допуск не проверяется.", uz: "LC miqdorni belgilamaydi — ruxsat tekshirilmaydi.", en: "The LC sets no quantity — tolerance is not checked." }),
        details: { reason: "no_lc_quantity" },
      }),
    ];
  }
  const Q = new Decimal(t.quantity);
  const unit = normUnit(t.quantityUnit);
  const countable = unit == null || COUNTABLE.has(unit);
  let min = Q;
  let max = Q;
  let mode: string;
  if (t.quantityTolerancePct) {
    min = Q.times(new Decimal(100).minus(t.quantityTolerancePct.minus)).div(100);
    max = Q.times(new Decimal(100).plus(t.quantityTolerancePct.plus)).div(100);
    mode = pick(lang, { ru: `допуск −${t.quantityTolerancePct.minus}% / +${t.quantityTolerancePct.plus}% по LC`, uz: `LC bo'yicha ruxsat −${t.quantityTolerancePct.minus}% / +${t.quantityTolerancePct.plus}%`, en: `LC tolerance −${t.quantityTolerancePct.minus}% / +${t.quantityTolerancePct.plus}%` });
  } else if (t.quantityQualifier === "about") {
    min = Q.times(0.9);
    max = Q.times(1.1);
    mode = pick(lang, { ru: "«около» — ±10% (ст. 30(a) UCP 600)", uz: "«taxminan» — ±10% (UCP 600 30(a))", en: '"about" — ±10% (UCP 600 art. 30(a))' });
  } else if (t.quantityQualifier === "maximum") {
    min = new Decimal(0);
    mode = pick(lang, { ru: "не более количества LC", uz: "LC miqdoridan ko'p emas", en: "not more than the LC quantity" });
  } else if (t.quantityQualifier === "minimum") {
    max = new Decimal(Number.MAX_SAFE_INTEGER);
    mode = pick(lang, { ru: "не менее количества LC", uz: "LC miqdoridan kam emas", en: "not less than the LC quantity" });
  } else if (t.quantityQualifier !== "exact" && !countable) {
    min = Q.times(0.95);
    max = Q.times(1.05);
    mode = pick(lang, { ru: "±5% (ст. 30(b) UCP 600: количество не в штуках и не в упаковочных единицах)", uz: "±5% (UCP 600 30(b): miqdor dona yoki qadoq birligida emas)", en: "±5% (UCP 600 art. 30(b): quantity not in units or packing units)" });
  } else {
    if (t.partialShipments === "allowed") min = new Decimal(0);
    mode =
      t.partialShipments === "allowed"
        ? pick(lang, { ru: "не более количества LC (частичные отгрузки разрешены)", uz: "LC miqdoridan ko'p emas (qisman jo'natish ruxsat)", en: "not more than the LC quantity (partial shipments allowed)" })
        : pick(lang, { ru: "ровно, без допуска: поштучный учёт, частичные отгрузки запрещены; 5% по ст. 30(b) не применяется", uz: "aniq, ruxsatsiz: dona hisobi, qisman jo'natish taqiqlangan; 30(b) bo'yicha 5% qo'llanilmaydi", en: "exact, no tolerance: counted in units, partial shipments prohibited; the 5% of art. 30(b) does not apply" });
  }
  const lcR = lcRef(ctx, "quantity", t.quantity);
  for (const d of docsOf(ctx, "INVOICE", "PACKING_LIST")) {
    const scope = `${d.docType}:${d.documentKey}`;
    const r = quantityOf(d);
    if (!r.ok) {
      if (r.reason === "absent" && d.docType !== "INVOICE") continue;
      out.push(fieldReview(ctx, "09", scope, d, r, "total_quantity"));
      continue;
    }
    const uFact = findFact(d, "quantity_unit");
    const docUnit = normUnit((uFact?.value as string | null) ?? r.fact.unit);
    const refs = [factRef(d, r.fact), lcR];
    if (unit && docUnit && unit !== docUnit) {
      out.push(
        mk("09", scope, {
          status: "needs_review",
          severity: "major",
          title: pick(lang, { ru: "Разные единицы количества", uz: "Miqdor birliklari har xil", en: "Different quantity units" }),
          message: pick(lang, {
            ru: `${docLabel(d)}: ${fmtNum(r.value, lang)} ${docUnit}, в LC — ${fmtNum(t.quantity, lang)} ${unit}. Для перевода нужна подтверждённая упаковка.`,
            uz: `${docLabel(d)}: ${fmtNum(r.value, lang)} ${docUnit}, LC da — ${fmtNum(t.quantity, lang)} ${unit}. O'tkazish uchun tasdiqlangan qadoq kerak.`,
            en: `${docLabel(d)}: ${fmtNum(r.value, lang)} ${docUnit}, LC: ${fmtNum(t.quantity, lang)} ${unit}. Conversion needs confirmed packing.`,
          }),
          details: { reason: "unit_mismatch", expected: t.quantity, actual: r.value },
          refs,
        }),
      );
      continue;
    }
    const v = new Decimal(r.value);
    const inRange = v.gte(min) && v.lte(max);
    const diff = v.minus(Q).toNumber();
    const details = { expected: t.quantity, actual: r.value, difference: diff, unit: unit ?? docUnit, min: min.toNumber(), max: max.toNumber(), mode };
    if (inRange) {
      out.push(
        mk("09", scope, {
          status: "ok",
          title: pick(lang, { ru: "Количество в пределах LC", uz: "Miqdor LC doirasida", en: "Quantity within the LC" }),
          message: pick(lang, {
            ru: `${docLabel(d)}: заявлено ${fmtNum(r.value, lang)} ${unit ?? ""}, LC — ${fmtNum(t.quantity, lang)} (${mode}).`,
            uz: `${docLabel(d)}: ${fmtNum(r.value, lang)} ${unit ?? ""} ko'rsatilgan, LC — ${fmtNum(t.quantity, lang)} (${mode}).`,
            en: `${docLabel(d)}: states ${fmtNum(r.value, lang)} ${unit ?? ""}, LC ${fmtNum(t.quantity, lang)} (${mode}).`,
          }),
          details,
          refs,
        }),
      );
    } else {
      out.push(
        mk("09", scope, {
          status: "discrepancy",
          severity: "major",
          title: pick(lang, { ru: `Количество вне допуска: ${fmtNum(r.value, lang)}`, uz: `Miqdor ruxsatdan tashqarida: ${fmtNum(r.value, lang)}`, en: `Quantity out of tolerance: ${fmtNum(r.value, lang)}` }),
          message: pick(lang, {
            ru: `${docLabel(d)}: ${fmtNum(r.value, lang)} ${unit ?? ""}, по LC ${fmtNum(t.quantity, lang)} — ${mode}. Не округляйте до нормы и не меняйте число в документе ради совпадения.`,
            uz: `${docLabel(d)}: ${fmtNum(r.value, lang)} ${unit ?? ""}, LC bo'yicha ${fmtNum(t.quantity, lang)} — ${mode}. Me'yorga yaxlitlamang va moslik uchun hujjatdagi raqamni o'zgartirmang.`,
            en: `${docLabel(d)}: ${fmtNum(r.value, lang)} ${unit ?? ""}, LC ${fmtNum(t.quantity, lang)} — ${mode}. Do not round to the norm or change the number to match.`,
          }),
          action: pick(lang, {
            ru: "Выясните фактическое количество. Если отгружено меньше — обсудите с покупателем и банком изменение LC.",
            uz: "Haqiqiy miqdorni aniqlang. Kamroq jo'natilgan bo'lsa — xaridor va bank bilan LC o'zgartirishini muhokama qiling.",
            en: "Establish the actual quantity. If less was shipped, discuss an LC amendment with the buyer and the bank.",
          }),
          responsible: "manager",
          details,
          refs,
          affected: [d.versionId],
        }),
      );
    }
  }
  if (!out.length) {
    out.push(mk("09", "docs", { status: "not_applicable", title: pick(lang, { ru: "Нет документов с количеством", uz: "Miqdorli hujjatlar yo'q", en: "No documents with quantity" }), message: T.noDocs(lang, "INVOICE / PACKING_LIST"), details: { reason: "no_quantity_docs" } }));
  }
  return out;
}
