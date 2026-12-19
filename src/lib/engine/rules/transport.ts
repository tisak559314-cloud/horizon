/** Rules 13 (route), 14 (shipment date), 15 (presentation period & expiry). */
import type { Finding } from "../../types";
import { diffDays, formatDate, maxIso, weekdayShort } from "../dates";
import { computeDeadlines } from "../deadlines";
import { placeTokens } from "../normalize";
import { type Ctx, type Sub, allRefs, docLabel, docsOf, factRef, fieldReview, joinTexts, lcRef, mk, readDate, readText, requiredDocsOf, worst } from "../context";
import { docTypeName, fieldName, pick, T } from "../messages";

const MANUAL_TRANSPORT = ["BILL_OF_LADING", "AIR_WAYBILL"] as const;

function noTransport(ctx: Ctx, code: "13" | "14"): Finding {
  const { lang } = ctx;
  const required = requiredDocsOf(ctx, "CMR").length > 0;
  return mk(code, "CMR", {
    status: "not_applicable",
    title: pick(lang, { ru: "Нет транспортного документа", uz: "Transport hujjati yo'q", en: "No transport document" }),
    message: required
      ? pick(lang, { ru: `CMR не загружена (${T.seeRule(lang, "02")}).`, uz: `CMR yuklanmagan (${T.seeRule(lang, "02")}).`, en: `No CMR uploaded (${T.seeRule(lang, "02")}).` })
      : pick(lang, {
          ru: `${ctx.lcVersionLabel} не требует CMR, транспортный документ не представлен.`,
          uz: `${ctx.lcVersionLabel} CMR talab qilmaydi, transport hujjati taqdim etilmagan.`,
          en: `${ctx.lcVersionLabel} does not call for a CMR and none was presented.`,
        }),
    details: { reason: required ? "missing_cmr" : "not_required" },
  });
}

function manualTransport(ctx: Ctx, code: "13" | "14"): Finding[] {
  const { lang } = ctx;
  return docsOf(ctx, ...MANUAL_TRANSPORT).map((d) =>
    mk(code, `${d.docType}:${d.documentKey}`, {
      status: "needs_review",
      title: pick(lang, { ru: "Ручная проверка перевозки", uz: "Tashishni qo'lda tekshirish", en: "Manual transport check" }),
      message: pick(lang, {
        ru: `${docTypeName(d.docType, lang)} ${docLabel(d)}: первая версия сервиса проверяет только автомобильную CMR. Проверьте маршрут и дату вручную.`,
        uz: `${docTypeName(d.docType, lang)} ${docLabel(d)}: xizmatning birinchi versiyasi faqat avtomobil CMR ni tekshiradi. Marshrut va sanani qo'lda tekshiring.`,
        en: `${docTypeName(d.docType, lang)} ${docLabel(d)}: version 1 only checks road CMRs. Check route and date manually.`,
      }),
      responsible: "specialist",
      details: { reason: "not_covered" },
      refs: [factRef(d, null)],
    }),
  );
}

/** City tokens of the LC place must all appear in the document place. Addresses are never used as proof. */
export function placeMatches(lcPlace: string, docPlace: string): boolean {
  const city = placeTokens(lcPlace.split(",")[0]);
  const doc = new Set(placeTokens(docPlace));
  if (!city.length) return false;
  return city.every((t) => doc.has(t));
}

export function rule13(ctx: Ctx): Finding[] {
  const { lang } = ctx;
  const t = ctx.terms!;
  const cmrs = docsOf(ctx, "CMR");
  const out: Finding[] = manualTransport(ctx, "13");
  if (!cmrs.length) return out.length ? out : [noTransport(ctx, "13")];
  const lcReceipt = t.placeOfReceipt ?? t.portOfLoading;
  const lcDelivery = t.placeOfDelivery ?? t.portOfDischarge;
  for (const d of cmrs) {
    const scope = `CMR:${d.documentKey}`;
    const subs: Sub[] = [];
    let failed: Finding | null = null;
    for (const [field, lcVal, lcField] of [
      ["place_of_receipt", lcReceipt, "placeOfReceipt"],
      ["place_of_delivery", lcDelivery, "placeOfDelivery"],
    ] as const) {
      if (!lcVal) continue;
      const r = readText(d, field);
      if (!r.ok) {
        failed = fieldReview(ctx, "13", scope, d, r, field, { responsible: "logistics" });
        break;
      }
      const ok = placeMatches(lcVal, r.value);
      subs.push({
        status: ok ? "ok" : "discrepancy",
        text: pick(lang, {
          ru: `${fieldName(field, lang)}: CMR «${r.value}», LC «${lcVal}»${ok ? " — совпадает." : " — не совпадает."}`,
          uz: `${fieldName(field, lang)}: CMR «${r.value}», LC «${lcVal}»${ok ? " — mos." : " — mos emas."}`,
          en: `${fieldName(field, lang)}: CMR "${r.value}", LC "${lcVal}"${ok ? " — matches." : " — does not match."}`,
        }),
        refs: [factRef(d, r.fact), lcRef(ctx, lcField, lcVal)],
        details: { field, expected: lcVal, actual: r.value },
      });
    }
    if (failed) {
      out.push(failed);
      continue;
    }
    if (!subs.length) {
      out.push(mk("13", scope, { status: "needs_review", title: T.noLcTitle(lang), message: T.lcTermMissing(lang, "placeOfDelivery"), details: { reason: "no_lc_places" } }));
      continue;
    }
    const status = worst(subs);
    const bad = subs.find((s) => s.status === "discrepancy");
    out.push(
      mk("13", scope, {
        status,
        severity: status === "discrepancy" ? "major" : "info",
        title:
          status === "ok"
            ? pick(lang, { ru: "Маршрут совпадает с LC", uz: "Marshrut LC bilan mos", en: "Route matches the LC" })
            : pick(lang, { ru: "Маршрут не совпадает с LC", uz: "Marshrut LC bilan mos emas", en: "Route differs from the LC" }),
        message:
          joinTexts(subs) +
          " " +
          pick(lang, {
            ru: "Адрес покупателя не доказывает место доставки — сравниваются только поля перевозки.",
            uz: "Xaridor manzili yetkazib berish joyini isbotlamaydi — faqat tashish maydonlari solishtiriladi.",
            en: "The buyer's address does not prove the place of delivery — only transport fields are compared.",
          }),
        action:
          status === "ok"
            ? null
            : pick(lang, {
                ru: "Попросите перевозчика исправить место в CMR по LC или обсудите изменение LC.",
                uz: "Tashuvchidan CMR dagi joyni LC bo'yicha tuzatishni so'rang yoki LC o'zgartirishini muhokama qiling.",
                en: "Ask the carrier to correct the place in the CMR per the LC, or discuss an LC amendment.",
              }),
        responsible: status === "ok" ? null : "logistics",
        details: bad?.details ?? {},
        refs: allRefs(subs),
        affected: status === "discrepancy" ? [d.versionId] : [],
      }),
    );
  }
  return out;
}

export function rule14(ctx: Ctx): Finding[] {
  const { lang } = ctx;
  const t = ctx.terms!;
  const cmrs = docsOf(ctx, "CMR");
  const out: Finding[] = manualTransport(ctx, "14");
  if (!cmrs.length) return out.length ? out : [noTransport(ctx, "14")];
  if (!t.latestShipmentDate) {
    return [...out, mk("14", "LC", { status: "needs_review", title: T.noLcTitle(lang), message: T.lcTermMissing(lang, "latestShipmentDate"), details: { reason: "no_latest_shipment" } })];
  }
  const latest = t.latestShipmentDate;
  const lcR = lcRef(ctx, "latestShipmentDate", latest);
  for (const d of cmrs) {
    const scope = `CMR:${d.documentKey}`;
    const r = readDate(d, "shipment_date");
    if (!r.ok) {
      out.push(fieldReview(ctx, "14", scope, d, r, "shipment_date", { responsible: "logistics", refs: [factRef(d, r.fact, "shipment_date"), lcR] }));
      continue;
    }
    const late = diffDays(latest, r.value);
    const refs = [factRef(d, r.fact), lcR];
    if (late > 0) {
      out.push(
        mk("14", scope, {
          status: "discrepancy",
          severity: "critical",
          title: pick(lang, { ru: `Просрочка отгрузки на ${late} дн.`, uz: `Jo'natish ${late} kunga kechikkan`, en: `Late shipment by ${late} day(s)` }),
          message: pick(lang, {
            ru: `Груз принят ${formatDate(r.value)}, последняя дата отгрузки по ${ctx.lcVersionLabel} — ${formatDate(latest)} включительно. Фактическую дату в CMR менять нельзя.`,
            uz: `Yuk ${formatDate(r.value)} da qabul qilingan, ${ctx.lcVersionLabel} bo'yicha oxirgi jo'natish sanasi — ${formatDate(latest)} (shu kun ham). CMR dagi haqiqiy sanani o'zgartirib bo'lmaydi.`,
            en: `Goods taken over on ${formatDate(r.value)}; the latest shipment date under ${ctx.lcVersionLabel} is ${formatDate(latest)} inclusive. The actual CMR date must not be changed.`,
          }),
          action: pick(lang, {
            ru: "Сообщите покупателю и банку; обсудите изменение LC (продление срока отгрузки) или согласие покупателя принять расхождение.",
            uz: "Xaridor va bankka xabar bering; LC o'zgartirishi (jo'natish muddatini uzaytirish) yoki xaridorning nomuvofiqlikni qabul qilishini muhokama qiling.",
            en: "Inform the buyer and the bank; discuss an LC amendment (extension) or the buyer's waiver of the discrepancy.",
          }),
          responsible: "manager",
          requirementQuote: t.sources?.latestShipmentDate?.quote ?? null,
          details: { expected: latest, actual: r.value, difference: late, unit: "days" },
          refs,
          affected: [d.versionId],
        }),
      );
    } else {
      out.push(
        mk("14", scope, {
          status: "ok",
          title: pick(lang, { ru: "Отгрузка в срок", uz: "Jo'natish o'z vaqtida", en: "Shipped on time" }),
          message: pick(lang, {
            ru: `Груз принят ${formatDate(r.value)} — не позже ${formatDate(latest)} (граничная дата допустима).`,
            uz: `Yuk ${formatDate(r.value)} da qabul qilingan — ${formatDate(latest)} dan kech emas (chegaraviy sana ruxsat).`,
            en: `Goods taken over on ${formatDate(r.value)} — not later than ${formatDate(latest)} (the boundary date is allowed).`,
          }),
          details: { expected: latest, actual: r.value, difference: late, unit: "days" },
          refs,
        }),
      );
    }
  }
  if (cmrs.length > 1 && t.partialShipments === "prohibited") {
    out.push(
      mk("14", "multiple", {
        status: "needs_review",
        severity: "major",
        title: pick(lang, { ru: "Несколько накладных при запрете частичных отгрузок", uz: "Qisman jo'natish taqiqlanganda bir nechta yuk xati", en: "Several CMRs while partial shipments are prohibited" }),
        message: pick(lang, {
          ru: "Проверьте, что все машины отправлены одной отгрузкой (одна дата, один маршрут) — иначе это частичная отгрузка.",
          uz: "Barcha mashinalar bitta jo'natma bilan yuborilganini tekshiring (bitta sana, bitta marshrut) — aks holda bu qisman jo'natish.",
          en: "Check that all trucks form one shipment (same date and route) — otherwise it is a partial shipment.",
        }),
        responsible: "specialist",
        details: { reason: "multiple_transport_docs" },
        refs: cmrs.map((d) => factRef(d, null)),
      }),
    );
  }
  return out;
}

export function rule15(ctx: Ctx): Finding[] {
  const { lang } = ctx;
  const t = ctx.terms!;
  const cmrs = docsOf(ctx, "CMR");
  const dates: string[] = [];
  for (const d of cmrs) {
    const r = readDate(d, "shipment_date");
    if (!r.ok) {
      return [
        mk("15", "presentation", {
          status: "needs_review",
          severity: "major",
          title: T.needsFieldTitle(lang),
          message: pick(lang, {
            ru: `Срок подачи зависит от даты отгрузки в ${docLabel(d)}, она не подтверждена (${T.seeRule(lang, "14")}).`,
            uz: `Topshirish muddati ${docLabel(d)} dagi jo'natish sanasiga bog'liq, u tasdiqlanmagan (${T.seeRule(lang, "14")}).`,
            en: `The presentation deadline depends on the shipment date in ${docLabel(d)}, which is not confirmed (${T.seeRule(lang, "14")}).`,
          }),
          details: { reason: "shipment_date_unreadable" },
          refs: [factRef(d, r.fact, "shipment_date")],
        }),
      ];
    }
    dates.push(r.value);
  }
  const shipment = maxIso(...dates);
  const dl = computeDeadlines(t, { shipmentDate: shipment, lang });
  const presentation = ctx.input.deal.plannedPresentationDate ?? ctx.input.today;
  const planned = !!ctx.input.deal.plannedPresentationDate;
  const refs = [lcRef(ctx, "expiryDate", t.expiryDate), lcRef(ctx, "presentationPeriodDays", t.presentationPeriodDays)];
  for (const d of cmrs) {
    const f = d.facts.find((x) => x.field === "shipment_date");
    if (f) refs.unshift(factRef(d, f));
  }
  const details = {
    shipmentDate: dl.shipmentDate,
    presentationDate: presentation,
    presentationDateSource: planned ? "planned" : "today",
    presentationPeriodDays: dl.presentationPeriodDays,
    presentationPeriodSource: dl.presentationPeriodSource,
    lastPresentationDate: dl.lastPresentationDate,
    recommendedPresentationDate: dl.recommendedPresentationDate,
    expiryDate: dl.expiryDate,
    limitingFactor: dl.limitingFactor,
    basis: dl.basis,
    warnings: dl.warnings,
  };
  if (!dl.lastPresentationDate) {
    return [mk("15", "presentation", { status: "needs_review", severity: "major", title: T.noLcTitle(lang), message: T.lcTermMissing(lang, "expiryDate"), details: { ...details, reason: "no_dates" }, refs })];
  }
  const last = dl.lastPresentationDate;
  const rec = dl.recommendedPresentationDate ?? last;
  if (presentation > last) {
    const late = diffDays(last, presentation);
    const calc = dl.basis.split(" → ")[0];
    return [
      mk("15", "presentation", {
        status: "discrepancy",
        severity: "critical",
        title: pick(lang, { ru: `Подача позже срока на ${late} дн.`, uz: `Topshirish muddatdan ${late} kun kech`, en: `Presentation late by ${late} day(s)` }),
        // One reference date (CF-5): the legal last day counts the delay; the "present by Friday" advice from the
        // basis is dropped here — after the deadline it only contradicts the day count.
        message:
          pick(lang, {
            ru: `${planned ? "Плановая дата подачи" : "Сегодня"} ${formatDate(presentation)}. Последний день подачи — ${weekdayShort(last, lang)} ${formatDate(last)} (${dl.limitingFactor === "expiry" ? "истечение LC" : "срок после отгрузки"}: ${calc}).`,
            uz: `${planned ? "Rejalashtirilgan topshirish sanasi" : "Bugun"} ${formatDate(presentation)}. Topshirishning oxirgi kuni — ${weekdayShort(last, lang)} ${formatDate(last)} (${dl.limitingFactor === "expiry" ? "LC muddati tugashi" : "jo'natishdan keyingi muddat"}: ${calc}).`,
            en: `${planned ? "Planned presentation date" : "Today"} ${formatDate(presentation)}. The last day for presentation was ${weekdayShort(last, lang)} ${formatDate(last)} (${dl.limitingFactor === "expiry" ? "LC expiry" : "period after shipment"}: ${calc}).`,
          }),
        action: pick(lang, {
          ru: "Срочно свяжитесь с банком: уточните возможность подачи и запросите согласие покупателя или изменение LC. Даже согласие покупателя не гарантирует выплату.",
          uz: "Zudlik bilan bank bilan bog'laning: topshirish imkoniyatini aniqlang va xaridor roziligini yoki LC o'zgartirishini so'rang. Xaridor roziligi ham to'lovni kafolatlamaydi.",
          en: "Contact the bank urgently: check whether presentation is still possible and request the buyer's waiver or an LC amendment. Even a waiver does not guarantee payment.",
        }),
        responsible: "manager",
        details: { ...details, expected: last, actual: presentation, difference: late, unit: "days" },
        refs,
      }),
    ];
  }
  const shifted = rec !== last;
  return [
    mk("15", "presentation", {
      status: "ok",
      title: pick(lang, {
        ru: `Подать до ${weekdayShort(rec, lang)} ${formatDate(rec)}`,
        uz: `${weekdayShort(rec, lang)} ${formatDate(rec)} gacha topshiring`,
        en: `Present by ${weekdayShort(rec, lang)} ${formatDate(rec)}`,
      }),
      message:
        pick(lang, {
          ru: `${dl.basis}. ${planned ? "Плановая подача" : "Сегодня"} ${formatDate(presentation)} — в пределах срока; LC истекает ${formatDate(dl.expiryDate)}.`,
          uz: `${dl.basis}. ${planned ? "Rejalashtirilgan topshirish" : "Bugun"} ${formatDate(presentation)} — muddat ichida; LC ${formatDate(dl.expiryDate)} da tugaydi.`,
          en: `${dl.basis}. ${planned ? "Planned presentation" : "Today"} ${formatDate(presentation)} is within the deadline; the LC expires on ${formatDate(dl.expiryDate)}.`,
        }) +
        (shifted
          ? " " +
            pick(lang, {
              ru: "Последний день выпадает на нерабочий день: перенос по ст. 29 UCP 600 уточните у банка.",
              uz: "Oxirgi kun dam olish kuniga to'g'ri keladi: UCP 600 29-moddasi bo'yicha ko'chirishni bankdan aniqlang.",
              en: "The last day is a non-banking day: confirm any UCP 600 art. 29 extension with the bank.",
            })
          : "") +
        (shipment
          ? ""
          : " " +
            pick(lang, {
              ru: "Даты отгрузки ещё нет — срок предварительный.",
              uz: "Jo'natish sanasi hali yo'q — muddat taxminiy.",
              en: "No shipment date yet — the deadline is preliminary.",
            })),
      details: { ...details, expected: last, actual: presentation, difference: diffDays(presentation, last), unit: "days" },
      refs,
    }),
  ];
}
