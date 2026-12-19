import type { DocType, Lang } from "@/lib/types";

/** Server-side wording (notifications, ICS, chat context). UI strings live in src/lib/i18n. */

export const DOC_NAMES: Record<DocType, Record<Lang, string>> = {
  LC: { ru: "Аккредитив", uz: "Akkreditiv", en: "Letter of Credit" },
  LC_AMENDMENT: { ru: "Изменение аккредитива", uz: "Akkreditiv o'zgarishi", en: "LC Amendment" },
  INVOICE: { ru: "Коммерческий счёт", uz: "Tijorat hisob-fakturasi", en: "Commercial Invoice" },
  PACKING_LIST: { ru: "Упаковочный лист", uz: "Qadoqlash varaqasi", en: "Packing List" },
  CMR: { ru: "Накладная CMR", uz: "CMR yuk xati", en: "CMR" },
  CERT_ORIGIN: { ru: "Сертификат происхождения", uz: "Kelib chiqish sertifikati", en: "Certificate of Origin" },
  BILL_OF_LADING: { ru: "Коносамент (B/L)", uz: "Konosament (B/L)", en: "Bill of Lading" },
  AIR_WAYBILL: { ru: "Авианакладная (AWB)", uz: "Aviayuk xati (AWB)", en: "Air Waybill" },
  INSURANCE: { ru: "Страховой полис", uz: "Sug'urta polisi", en: "Insurance document" },
  INSPECTION: { ru: "Акт инспекции", uz: "Inspeksiya dalolatnomasi", en: "Inspection certificate" },
  OTHER: { ru: "Другой документ", uz: "Boshqa hujjat", en: "Other document" },
};

export function docName(t: DocType, lang: Lang): string {
  return DOC_NAMES[t]?.[lang] ?? t;
}

/** Russian plural: 1 день, 2 дня, 5 дней. */
export function ruDays(n: number): string {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return "дней";
  if (b === 1) return "день";
  if (b >= 2 && b <= 4) return "дня";
  return "дней";
}

export function daysLeftPhrase(n: number, lang: Lang): string {
  if (lang === "ru") {
    const verb = n % 10 === 1 && n % 100 !== 11 ? "Остался" : "Осталось";
    return `${verb} ${n} ${ruDays(n)}`;
  }
  if (lang === "uz") return `${n} kun qoldi`;
  return `${n} day${n === 1 ? "" : "s"} left`;
}
