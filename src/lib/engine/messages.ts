/**
 * Localized message templates for the engine (ru — primary, uz — Latin script, en).
 */
import type { DocType, FindingStatus, Lang, Responsible } from "../types";

export type Tri = Record<Lang, string>;

/** Pick the variant for `lang` (falls back to ru). */
export function pick(lang: Lang, v: Tri): string {
  return v[lang] ?? v.ru;
}

/** Group digits: 100000 → "100 000" (ru/uz) / "100,000" (en). Keeps decimals as given (max 2, trailing zeros trimmed unless money). */
export function fmtNum(n: number | null | undefined, lang: Lang = "ru", opts?: { money?: boolean }): string {
  if (n == null || Number.isNaN(n)) return "—";
  const neg = n < 0;
  const abs = Math.abs(n);
  let s = opts?.money ? abs.toFixed(2) : String(Math.round(abs * 1e6) / 1e6);
  if (s.includes("e")) s = abs.toFixed(2);
  const [i, f] = s.split(".");
  const grouped = i.replace(/\B(?=(\d{3})+(?!\d))/g, lang === "en" ? "," : " ");
  const dec = lang === "en" ? "." : ",";
  return `${neg ? "−" : ""}${grouped}${f ? dec + f : ""}`;
}

export function fmtSigned(n: number, lang: Lang = "ru"): string {
  return n > 0 ? `+${fmtNum(n, lang)}` : fmtNum(n, lang);
}

export function fmtMoney(n: number | null | undefined, currency: string | null | undefined, lang: Lang = "ru"): string {
  if (n == null) return "—";
  return `${fmtNum(n, lang, { money: true })} ${currency ?? ""}`.trim();
}

const DOC_NAMES: Record<DocType, Tri> = {
  LC: { ru: "Аккредитив", uz: "Akkreditiv", en: "Letter of credit" },
  LC_AMENDMENT: { ru: "Изменение аккредитива", uz: "Akkreditivga o'zgartirish", en: "LC amendment" },
  INVOICE: { ru: "Коммерческий счёт (инвойс)", uz: "Tijorat hisob-fakturasi (invoys)", en: "Commercial invoice" },
  PACKING_LIST: { ru: "Упаковочный лист", uz: "Qadoqlash varaqasi", en: "Packing list" },
  CMR: { ru: "Накладная CMR", uz: "CMR yuk xati", en: "CMR consignment note" },
  CERT_ORIGIN: { ru: "Сертификат происхождения", uz: "Kelib chiqish sertifikati", en: "Certificate of origin" },
  BILL_OF_LADING: { ru: "Коносамент", uz: "Konosament", en: "Bill of lading" },
  AIR_WAYBILL: { ru: "Авианакладная", uz: "Aviayuk xati", en: "Air waybill" },
  INSURANCE: { ru: "Страховой документ", uz: "Sug'urta hujjati", en: "Insurance document" },
  INSPECTION: { ru: "Сертификат инспекции", uz: "Inspeksiya sertifikati", en: "Inspection certificate" },
  OTHER: { ru: "Другой документ", uz: "Boshqa hujjat", en: "Other document" },
};

export function docTypeName(t: DocType, lang: Lang): string {
  return pick(lang, DOC_NAMES[t] ?? DOC_NAMES.OTHER);
}

const RESPONSIBLE: Record<Responsible, Tri> = {
  warehouse: { ru: "склад", uz: "ombor", en: "warehouse" },
  accountant: { ru: "бухгалтер", uz: "buxgalter", en: "accountant" },
  logistics: { ru: "логист", uz: "logist", en: "logistics" },
  manager: { ru: "менеджер по экспорту", uz: "eksport menejeri", en: "export manager" },
  bank: { ru: "банк", uz: "bank", en: "bank" },
  specialist: { ru: "специалист по аккредитивам", uz: "akkreditiv mutaxassisi", en: "LC specialist" },
  issuer: { ru: "составитель документа", uz: "hujjatni tuzuvchi", en: "document issuer" },
};

export function responsibleName(r: Responsible, lang: Lang): string {
  return pick(lang, RESPONSIBLE[r]);
}

const STATUS: Record<FindingStatus, Tri> = {
  ok: { ru: "Совпадает", uz: "Mos keladi", en: "Match" },
  discrepancy: { ru: "Расхождение", uz: "Nomuvofiqlik", en: "Discrepancy" },
  needs_review: { ru: "Нужна проверка", uz: "Tekshirish kerak", en: "Needs review" },
  not_applicable: { ru: "Не применяется", uz: "Qo'llanilmaydi", en: "Not applicable" },
};

export function statusName(s: FindingStatus, lang: Lang): string {
  return pick(lang, STATUS[s]);
}

const FIELDS: Record<string, Tri> = {
  doc_number: { ru: "номер документа", uz: "hujjat raqami", en: "document number" },
  doc_date: { ru: "дата документа", uz: "hujjat sanasi", en: "document date" },
  lc_number_ref: { ru: "ссылка на номер LC", uz: "LC raqamiga havola", en: "LC number reference" },
  invoice_number_ref: { ru: "ссылка на номер счёта", uz: "hisob raqamiga havola", en: "invoice number reference" },
  seller_name: { ru: "продавец / отправитель", uz: "sotuvchi / jo'natuvchi", en: "seller / consignor" },
  buyer_name: { ru: "покупатель", uz: "xaridor", en: "buyer" },
  consignee_name: { ru: "получатель груза", uz: "yuk oluvchi", en: "consignee" },
  issuer_name: { ru: "кем выдан", uz: "kim tomonidan berilgan", en: "issuer" },
  goods_description: { ru: "описание товара", uz: "tovar tavsifi", en: "goods description" },
  currency: { ru: "валюта", uz: "valyuta", en: "currency" },
  unit_price: { ru: "цена за единицу", uz: "birlik narxi", en: "unit price" },
  total_quantity: { ru: "итоговое количество", uz: "jami miqdor", en: "total quantity" },
  total_amount: { ru: "итоговая сумма", uz: "jami summa", en: "total amount" },
  discount_amount: { ru: "скидка", uz: "chegirma", en: "discount" },
  charges_amount: { ru: "сборы", uz: "yig'imlar", en: "charges" },
  origin_country: { ru: "страна происхождения", uz: "kelib chiqish mamlakati", en: "country of origin" },
  total_packages: { ru: "число мест", uz: "joylar soni", en: "number of packages" },
  net_weight: { ru: "вес нетто", uz: "sof og'irlik", en: "net weight" },
  gross_weight: { ru: "вес брутто", uz: "yalpi og'irlik", en: "gross weight" },
  place_of_receipt: { ru: "место принятия груза", uz: "yukni qabul qilish joyi", en: "place of taking in charge" },
  place_of_delivery: { ru: "место назначения", uz: "yetkazib berish joyi", en: "place of delivery" },
  shipment_date: { ru: "дата отгрузки", uz: "jo'natish sanasi", en: "shipment date" },
  signed: { ru: "подпись", uz: "imzo", en: "signature" },
  stamp_present: { ru: "печать", uz: "muhr", en: "stamp" },
  carrier_mark_present: { ru: "отметка перевозчика", uz: "tashuvchi belgisi", en: "carrier's mark" },
  corrections_present: { ru: "исправления", uz: "tuzatishlar", en: "corrections" },
  corrections_authenticated: { ru: "заверение исправлений", uz: "tuzatishlarni tasdiqlash", en: "authentication of corrections" },
  "item.description": { ru: "описание позиции", uz: "pozitsiya tavsifi", en: "line description" },
  "item.quantity": { ru: "количество в строке", uz: "qatordagi miqdor", en: "line quantity" },
  "item.unit_price": { ru: "цена в строке", uz: "qatordagi narx", en: "line unit price" },
  "item.amount": { ru: "сумма строки", uz: "qator summasi", en: "line amount" },
  "item.cartons": { ru: "число коробок в строке", uz: "qatordagi qutilar soni", en: "cartons in line" },
  "item.pcs_per_carton": { ru: "штук в коробке", uz: "qutidagi donalar", en: "pieces per carton" },
  "item.net_weight": { ru: "нетто строки", uz: "qator sof og'irligi", en: "line net weight" },
  "item.gross_weight": { ru: "брутто строки", uz: "qator yalpi og'irligi", en: "line gross weight" },
  // LC term fields
  latestShipmentDate: { ru: "последняя дата отгрузки", uz: "oxirgi jo'natish sanasi", en: "latest shipment date" },
  expiryDate: { ru: "дата истечения", uz: "amal qilish muddati", en: "expiry date" },
  presentationPeriodDays: { ru: "срок представления", uz: "taqdim etish muddati", en: "presentation period" },
  amount: { ru: "сумма LC", uz: "LC summasi", en: "LC amount" },
  quantity: { ru: "количество", uz: "miqdor", en: "quantity" },
  requiredDocuments: { ru: "список документов", uz: "hujjatlar ro'yxati", en: "required documents" },
  removeRequiredDocumentIds: { ru: "исключение документов", uz: "hujjatlarni chiqarish", en: "removed documents" },
  goodsDescription: { ru: "описание товара", uz: "tovar tavsifi", en: "goods description" },
  placeOfReceipt: { ru: "место принятия", uz: "qabul qilish joyi", en: "place of receipt" },
  placeOfDelivery: { ru: "место назначения", uz: "manzil", en: "place of delivery" },
  partialShipments: { ru: "частичные отгрузки", uz: "qisman jo'natish", en: "partial shipments" },
  unitPrice: { ru: "цена за единицу", uz: "birlik narxi", en: "unit price" },
  applicant: { ru: "заявитель", uz: "ariza beruvchi", en: "applicant" },
  beneficiary: { ru: "бенефициар", uz: "benefitsiar", en: "beneficiary" },
};

export function fieldName(field: string, lang: Lang): string {
  const f = FIELDS[field];
  return f ? pick(lang, f) : field;
}

/* ───────────── common templates ───────────── */

export const T = {
  needsFieldCheck: (lang: Lang, field: string, docLabel: string) =>
    pick(lang, {
      ru: `Нужна сверка поля «${fieldName(field, lang)}» в ${docLabel}: значение не прочитано надёжно или отсутствует. Окончательный вывод не делается до подтверждения.`,
      uz: `${docLabel} hujjatidagi «${fieldName(field, lang)}» maydonini tekshirish kerak: qiymat ishonchli o'qilmadi yoki yo'q. Tasdiqlanmaguncha yakuniy xulosa chiqarilmaydi.`,
      en: `Field "${fieldName(field, lang)}" in ${docLabel} needs review: the value is unreadable or missing. No final conclusion until it is confirmed.`,
    }),
  needsFieldTitle: (lang: Lang) => pick(lang, { ru: "Нужна сверка поля", uz: "Maydonni tekshirish kerak", en: "Field needs review" }),
  confirmFieldAction: (lang: Lang) =>
    pick(lang, {
      ru: "Откройте оригинал, подтвердите или исправьте значение вручную — проверка пересчитается.",
      uz: "Asl nusxani oching, qiymatni qo'lda tasdiqlang yoki tuzating — tekshiruv qayta hisoblanadi.",
      en: "Open the original and confirm or correct the value manually — the check will be recomputed.",
    }),
  blockedByAmendment: (lang: Lang, n: number) =>
    pick(lang, {
      ru: `Заблокировано до подтверждения изменения №${n}`,
      uz: `${n}-sonli o'zgartirish tasdiqlanguncha bloklangan`,
      en: `Blocked until amendment No. ${n} is confirmed`,
    }),
  blockedMessage: (lang: Lang, n: number, fields: string[]) =>
    pick(lang, {
      ru: `Изменение №${n} ещё не принято, но меняет: ${fields.map((f) => fieldName(f, lang)).join(", ")}. Вывод по этому правилу остановлен, чтобы не опираться на неподтверждённые условия.`,
      uz: `${n}-sonli o'zgartirish hali qabul qilinmagan, lekin quyidagilarni o'zgartiradi: ${fields.map((f) => fieldName(f, lang)).join(", ")}. Tasdiqlanmagan shartlarga tayanmaslik uchun ushbu qoida bo'yicha xulosa to'xtatildi.`,
      en: `Amendment No. ${n} is not accepted yet but changes: ${fields.map((f) => fieldName(f, lang)).join(", ")}. The conclusion of this rule is on hold to avoid relying on unconfirmed terms.`,
    }),
  blockedAction: (lang: Lang) =>
    pick(lang, {
      ru: "Получите от банка подтверждение статуса изменения и отметьте его как принятое или отклонённое.",
      uz: "Bankdan o'zgartirish holatini tasdiqlab oling va uni qabul qilingan yoki rad etilgan deb belgilang.",
      en: "Get the amendment status confirmed by the bank and mark it accepted or rejected.",
    }),
  noLc: (lang: Lang) =>
    pick(lang, {
      ru: "Условия аккредитива не загружены — сравнивать не с чем.",
      uz: "Akkreditiv shartlari yuklanmagan — solishtiradigan narsa yo'q.",
      en: "LC terms are not loaded — nothing to compare with.",
    }),
  noLcTitle: (lang: Lang) => pick(lang, { ru: "Нет условий LC", uz: "LC shartlari yo'q", en: "No LC terms" }),
  lcTermMissing: (lang: Lang, field: string) =>
    pick(lang, {
      ru: `В условиях LC не найдено поле «${fieldName(field, lang)}». Уточните текст аккредитива.`,
      uz: `LC shartlarida «${fieldName(field, lang)}» maydoni topilmadi. Akkreditiv matnini aniqlang.`,
      en: `LC terms do not contain "${fieldName(field, lang)}". Check the LC text.`,
    }),
  noDocs: (lang: Lang, what: string) =>
    pick(lang, {
      ru: `В комплекте нет документов для этой проверки (${what}).`,
      uz: `To'plamda ushbu tekshiruv uchun hujjatlar yo'q (${what}).`,
      en: `The set has no documents for this check (${what}).`,
    }),
  seeRule: (lang: Lang, code: string) =>
    pick(lang, { ru: `см. правило ${code}`, uz: `${code}-qoidaga qarang`, en: `see rule ${code}` }),
};

/** Final report line (spec p.17). Never promises payment. */
export function finalLine(lang: Lang, open: { discrepancy: number; needs_review: number; missing: number }): string {
  if (open.discrepancy === 0 && open.needs_review === 0 && open.missing === 0) {
    return pick(lang, {
      ru: "По выполненным автоматическим проверкам открытых расхождений нет. Проверьте оригиналы и отметки перевозчика. Окончательное решение принимает банк.",
      uz: "Bajarilgan avtomatik tekshiruvlar bo'yicha ochiq nomuvofiqliklar yo'q. Asl nusxalarni va tashuvchi belgilarini tekshiring. Yakuniy qarorni bank qabul qiladi.",
      en: "Automated checks found no open discrepancies. Verify the originals and the carrier's marks. The final decision rests with the bank.",
    });
  }
  // D8: lead with the counts, one instruction, no "Открытые замечания: расхождений — 1" wording
  const parts: string[] = [];
  if (open.discrepancy) parts.push(pick(lang, { ru: `расхождений: ${open.discrepancy}`, uz: `nomuvofiqliklar: ${open.discrepancy}`, en: `discrepancies: ${open.discrepancy}` }));
  if (open.needs_review) parts.push(pick(lang, { ru: `требуют проверки: ${open.needs_review}`, uz: `tekshirish kerak: ${open.needs_review}`, en: `need review: ${open.needs_review}` }));
  if (open.missing) parts.push(pick(lang, { ru: `не хватает документов: ${open.missing}`, uz: `yetishmayotgan hujjatlar: ${open.missing}`, en: `missing documents: ${open.missing}` }));
  const list = parts.join(", ");
  const head = list.charAt(0).toUpperCase() + list.slice(1);
  return pick(lang, {
    ru: `${head} — устраните до подачи в банк. Окончательное решение принимает банк.`,
    uz: `${head} — bankka topshirishdan oldin bartaraf eting. Yakuniy qarorni bank qabul qiladi.`,
    en: `${head} — resolve before presenting to the bank. The final decision rests with the bank.`,
  });
}
