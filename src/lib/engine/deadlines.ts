/**
 * Hard LC deadlines (spec p.8): latest shipment, presentation period (UCP 14(c)), expiry, weekend shift (UCP 29).
 */
import type { DeadlineInfo, Lang, LcTerms } from "../types";
import { addDays, formatDate, formatDayMonth, isUzHoliday, isValidIso, isWorkingDay, previousWorkingDay, uzHolidayName, weekdayName, weekdayShort } from "./dates";
import { pick } from "./messages";

const ORIGINAL_TRANSPORT_DOCS = ["CMR", "BILL_OF_LADING", "AIR_WAYBILL"];

/**
 * `shipmentSource` tells what `shipmentDate` is (the transport document's date or the planned one); when it is not
 * given, the result leaves `shipmentSource` out for a passed date (the UI then infers it).
 */
export function computeDeadlines(terms: LcTerms, opts: { shipmentDate?: string | null; shipmentSource?: "actual" | "planned"; lang: Lang }): DeadlineInfo {
  const lang = opts.lang;
  const warnings: string[] = [];
  const latest = isValidIso(terms.latestShipmentDate) ? terms.latestShipmentDate : null;
  const expiry = isValidIso(terms.expiryDate) ? terms.expiryDate : null;
  const actualShipment = isValidIso(opts.shipmentDate ?? null) ? (opts.shipmentDate as string) : null;
  const shipment = actualShipment ?? latest;

  const lcPeriod = terms.presentationPeriodDays;
  const periodSource: DeadlineInfo["presentationPeriodSource"] = lcPeriod != null && lcPeriod > 0 ? "lc" : "ucp_default";
  const period = periodSource === "lc" ? (lcPeriod as number) : 21;
  if (periodSource === "ucp_default") {
    const hasTransportOriginal = terms.requiredDocuments.some((d) => ORIGINAL_TRANSPORT_DOCS.includes(d.docType));
    warnings.push(
      hasTransportOriginal
        ? pick(lang, {
            ru: "Срок представления в LC не указан — применён 21 календарный день после отгрузки по ст. 14(c) UCP 600, но не позже даты истечения.",
            uz: "LC da taqdim etish muddati ko'rsatilmagan — UCP 600 14(c)-moddasi bo'yicha jo'natishdan keyin 21 kalendar kuni qo'llanildi, lekin amal qilish muddatidan kech emas.",
            en: "The LC states no presentation period — 21 calendar days after shipment apply under UCP 600 art. 14(c), but not later than expiry.",
          })
        : pick(lang, {
            ru: "Срок представления в LC не указан, оригинал транспортного документа не требуется: 21 день по ст. 14(c) взят условно. Ориентируйтесь на дату истечения и уточните у банка.",
            uz: "LC da taqdim etish muddati ko'rsatilmagan, transport hujjatining asl nusxasi talab qilinmaydi: 14(c) bo'yicha 21 kun shartli olindi. Amal qilish muddatiga qarang va bankdan aniqlang.",
            en: "No presentation period and no original transport document required: 21 days per art. 14(c) used as an assumption. Rely on expiry and confirm with the bank.",
          }),
    );
  }
  if (!actualShipment && latest) {
    warnings.push(
      pick(lang, {
        ru: `Фактическая дата отгрузки ещё неизвестна — расчёт от последней разрешённой даты ${formatDate(latest)}. После получения CMR срок пересчитается.`,
        uz: `Haqiqiy jo'natish sanasi hali noma'lum — hisob oxirgi ruxsat etilgan sana ${formatDate(latest)} dan. CMR olingach muddat qayta hisoblanadi.`,
        en: `Actual shipment date is not known yet — computed from the latest shipment date ${formatDate(latest)}. It will be recomputed once the CMR is in.`,
      }),
    );
  }

  let lastPresentation: string | null = null;
  let limiting: DeadlineInfo["limitingFactor"] = null;
  let byPeriod: string | null = null;
  if (shipment) {
    byPeriod = addDays(shipment, period);
    if (expiry && expiry < byPeriod) {
      lastPresentation = expiry;
      limiting = "expiry";
    } else {
      lastPresentation = byPeriod;
      limiting = "period";
    }
  } else if (expiry) {
    lastPresentation = expiry;
    limiting = "expiry";
  }

  let recommended: string | null = null;
  if (lastPresentation) {
    recommended = previousWorkingDay(lastPresentation);
    if (recommended !== lastPresentation) {
      const why = isUzHoliday(lastPresentation)
        ? uzHolidayName(lastPresentation, lang)
        : weekdayName(lastPresentation, lang);
      warnings.push(
        pick(lang, {
          ru: `${formatDate(lastPresentation)} — ${why}. Ст. 29 UCP 600 может перенести срок на следующий рабочий день банка, но это нужно подтвердить в банке. Безопаснее подать до ${weekdayShort(recommended, lang)} ${formatDate(recommended)}.`,
          uz: `${formatDate(lastPresentation)} — ${why}. UCP 600 29-moddasi muddatni bankning keyingi ish kuniga ko'chirishi mumkin, lekin buni bankda tasdiqlash kerak. ${weekdayShort(recommended, lang)} ${formatDate(recommended)} gacha topshirish xavfsizroq.`,
          en: `${formatDate(lastPresentation)} is a ${why}. UCP 600 art. 29 may extend to the bank's next banking day, but confirm with the bank. Safer to present by ${weekdayShort(recommended, lang)} ${formatDate(recommended)}.`,
        }),
      );
    }
    warnings.push(
      pick(lang, {
        ru: "Плавающие праздники (Рамазан и Курбан хайит) и режим работы банка проверьте по календарю банка. Последняя дата отгрузки не переносится.",
        uz: "Ko'chma bayramlar (Ramazon va Qurbon hayit) va bank ish tartibini bank kalendari bo'yicha tekshiring. Oxirgi jo'natish sanasi ko'chirilmaydi.",
        en: "Check moving holidays (Ramazon / Qurbon hayit) and banking hours in the bank calendar. The latest shipment date is never extended.",
      }),
    );
  }

  // basis text, e.g. "18.11 + 10 дн. = 28.11 (суббота) → подать до пт 27.11"
  let basis = "";
  const days = pick(lang, { ru: "дн.", uz: "kun", en: "days" });
  const submit = pick(lang, { ru: "подать до", uz: "topshirish", en: "present by" });
  if (shipment && byPeriod && lastPresentation) {
    basis = `${formatDayMonth(shipment)} + ${period} ${days} = ${formatDayMonth(byPeriod)}`;
    if (!isWorkingDay(byPeriod) && limiting === "period") basis += ` (${weekdayName(byPeriod, lang)})`;
    if (limiting === "expiry") {
      basis += pick(lang, {
        ru: `, но LC истекает ${formatDayMonth(expiry)}`,
        uz: `, lekin LC ${formatDayMonth(expiry)} da tugaydi`,
        en: `, but the LC expires on ${formatDayMonth(expiry)}`,
      });
    }
    basis += ` → ${submit} ${recommended ? `${weekdayShort(recommended, lang)} ${formatDayMonth(recommended)}` : ""}`.trimEnd();
  } else if (lastPresentation) {
    basis = pick(lang, {
      ru: `Нет даты отгрузки — ориентир по дате истечения ${formatDayMonth(lastPresentation)} → ${submit} ${weekdayShort(recommended!, lang)} ${formatDayMonth(recommended)}`,
      uz: `Jo'natish sanasi yo'q — amal qilish muddati ${formatDayMonth(lastPresentation)} bo'yicha → ${submit} ${weekdayShort(recommended!, lang)} ${formatDayMonth(recommended)}`,
      en: `No shipment date — based on expiry ${formatDayMonth(lastPresentation)} → ${submit} ${weekdayShort(recommended!, lang)} ${formatDayMonth(recommended)}`,
    });
  } else {
    basis = pick(lang, {
      ru: "Недостаточно данных: в LC нет даты отгрузки и даты истечения.",
      uz: "Ma'lumot yetarli emas: LC da jo'natish va amal qilish sanalari yo'q.",
      en: "Not enough data: the LC has no shipment or expiry date.",
    });
  }

  return {
    latestShipmentDate: latest,
    expiryDate: expiry,
    shipmentDate: shipment,
    ...(actualShipment ? (opts.shipmentSource ? { shipmentSource: opts.shipmentSource } : {}) : { shipmentSource: latest ? ("latest" as const) : null }),
    presentationPeriodDays: period,
    presentationPeriodSource: periodSource,
    lastPresentationDate: lastPresentation,
    recommendedPresentationDate: recommended,
    limitingFactor: limiting,
    basis,
    warnings,
  };
}
