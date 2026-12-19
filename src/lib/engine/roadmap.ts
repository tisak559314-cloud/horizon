/**
 * "Начать" — roadmap of tasks from LC terms only (deterministic; AI may add suggestions on top).
 */
import type { Deal, DocType, Lang, LcTerms, MilestoneKind, Responsible, RoadmapTask, TaskStatus } from "../types";
import { addDays, addWorkingDays, formatDayMonth, isValidIso, minIso, previousWorkingDay, weekdayName } from "./dates";
import { computeDeadlines } from "./deadlines";
import { docTypeName, fmtNum, pick, type Tri } from "./messages";

export type RoadmapTaskDraft = Omit<RoadmapTask, "id" | "dealId" | "createdAt" | "completedAt" | "status"> & { status?: TaskStatus };

const TRANSPORT_DOC: Record<string, DocType> = { road: "CMR", sea: "BILL_OF_LADING", air: "AIR_WAYBILL", rail: "OTHER", multimodal: "BILL_OF_LADING" };
/** Russian accusative for «Получить …» (the nominative «Получить Накладная CMR» reads wrong). */
const RU_TRANSPORT_ACC: Partial<Record<DocType, string>> = { CMR: "накладную CMR", BILL_OF_LADING: "коносамент", AIR_WAYBILL: "авианакладную" };

/**
 * Internal (soft) preparation task date: a weekend / holiday moves it to the previous working day,
 * but never into the past — when the unshifted date is today or later and the shift would land before
 * today, the task is due today. Hard bank deadlines do not use this (they keep the UCP rules).
 */
export function softShift(raw: string, today: string): { date: string; clamped: boolean } {
  const wd = previousWorkingDay(raw);
  if (wd < today && raw >= today) return { date: today, clamped: true };
  return { date: wd, clamped: false };
}

/** LC wording inside quotes without its own trailing punctuation, so the template's "." is not doubled («…INV-045.».). */
export function lcQuote(text: string): string {
  return text.trim().replace(/[\s.;,:]+$/u, "");
}

/** "500 000 USD" / "500,000 USD"; "—" when the LC has no amount. */
function amountText(terms: LcTerms, lang: Lang): string {
  if (terms.amount == null) return "—";
  return `${fmtNum(terms.amount, lang)}${terms.currency ? ` ${terms.currency}` : ""}`;
}

function todayWord(lang: Lang): string {
  return pick(lang, { ru: "сегодня", uz: "bugun", en: "today" });
}

interface Opts {
  today: string;
  deal: Pick<Deal, "transportMode" | "bankRole" | "plannedShipmentDate">;
  presentDocTypes: DocType[];
  shipmentDate?: string | null;
  lang: Lang;
}

export function buildRoadmap(terms: LcTerms, opts: Opts): RoadmapTaskDraft[] {
  const { lang } = opts;
  const tasks: RoadmapTaskDraft[] = [];
  const present = new Set(opts.presentDocTypes);
  const latest = isValidIso(terms.latestShipmentDate) ? terms.latestShipmentDate : null;
  const planned = isValidIso(opts.deal.plannedShipmentDate) ? opts.deal.plannedShipmentDate : null;
  const actual = isValidIso(opts.shipmentDate ?? null) ? (opts.shipmentDate as string) : null;
  /** the date production / documents are planned against */
  const shipBase = actual ?? minIso(planned, latest);
  const dl = computeDeadlines(terms, { shipmentDate: actual ?? planned ?? null, lang });
  const d = pick(lang, { ru: "дн.", uz: "kun", en: "days" });

  const add = (
    kind: MilestoneKind,
    title: Tri,
    description: Tri | null,
    dueDate: string | null,
    o: { hard?: boolean; responsible?: Responsible | null; docType?: DocType | null; dateBasis?: string | null; status?: TaskStatus },
  ) => {
    tasks.push({
      kind,
      title: pick(lang, title),
      description: description ? pick(lang, description) : null,
      dueDate,
      hard: o.hard ?? false,
      responsible: o.responsible ?? null,
      docType: o.docType ?? null,
      source: "rules",
      dateBasis: o.dateBasis ?? null,
      order: tasks.length,
      ...(o.status ? { status: o.status } : {}),
    });
  };
  /** soft task: N days before a base date, moved to a working day on or before */
  const before = (base: string | null, n: number): { date: string | null; basis: string | null } => {
    if (!base) return { date: null, basis: null };
    const raw = addDays(base, -n);
    const { date: wd, clamped } = softShift(raw, opts.today);
    let basis = `${formatDayMonth(base)} − ${n} ${d} = ${formatDayMonth(raw)}`;
    if (wd !== raw) basis += ` (${weekdayName(raw, lang)}) → ${clamped ? todayWord(lang) : formatDayMonth(wd)}`;
    return { date: wd, basis };
  };

  // 1. LC review
  if (isValidIso(terms.issueDate)) {
    const due = softShift(addDays(terms.issueDate, 3), opts.today).date;
    add(
      "lc_review",
      { ru: "Проверить условия аккредитива", uz: "Akkreditiv shartlarini tekshirish", en: "Review the LC terms" },
      {
        ru: "Сверьте сроки, место подачи, список документов и доступность сертификата. Несогласные условия — запросите изменение до отгрузки.",
        uz: "Muddatlar, topshirish joyi, hujjatlar ro'yxati va sertifikat mavjudligini tekshiring. Mos kelmaydigan shartlar uchun jo'natishdan oldin o'zgartirish so'rang.",
        en: "Check dates, place of presentation, the document list and certificate availability. Request amendments for unacceptable terms before shipment.",
      },
      due,
      { responsible: "manager", docType: "LC", dateBasis: `${formatDayMonth(terms.issueDate)} + 3 ${d}` },
    );
  } else {
    add(
      "lc_review",
      { ru: "Проверить условия аккредитива", uz: "Akkreditiv shartlarini tekshirish", en: "Review the LC terms" },
      null,
      softShift(addDays(opts.today, 2), opts.today).date,
      { responsible: "manager", docType: "LC", dateBasis: pick(lang, { ru: "сегодня + 2 дн.", uz: "bugun + 2 kun", en: "today + 2 days" }) },
    );
  }

  // 2. production
  const prod = before(shipBase, 10);
  add(
    "production",
    { ru: "Завершить производство и упаковку", uz: "Ishlab chiqarish va qadoqlashni yakunlash", en: "Finish production and packing" },
    {
      ru: `Количество — ${terms.quantity != null ? fmtNum(terms.quantity, lang) : "?"} ${terms.quantityUnit ?? ""}${terms.quantityQualifier === "exact" ? " (ровно)" : ""}. Зафиксируйте число коробок и штук в коробке — из них считается упаковочный лист.`,
      uz: `Miqdor — ${terms.quantity != null ? fmtNum(terms.quantity, lang) : "?"} ${terms.quantityUnit ?? ""}${terms.quantityQualifier === "exact" ? " (aniq)" : ""}. Qutilar sonini va qutidagi donalarni qayd eting — qadoqlash varaqasi shulardan hisoblanadi.`,
      en: `Quantity — ${terms.quantity != null ? fmtNum(terms.quantity, lang) : "?"} ${terms.quantityUnit ?? ""}${terms.quantityQualifier === "exact" ? " (exactly)" : ""}. Record cartons and pieces per carton — the packing list is computed from them.`,
    },
    prod.date,
    { responsible: "warehouse", dateBasis: prod.basis },
  );

  // 3. transport booking
  const book = before(shipBase, 7);
  add(
    "transport_booking",
    { ru: "Забронировать перевозку", uz: "Tashishni bron qilish", en: "Book transport" },
    {
      ru: `Маршрут: ${terms.placeOfReceipt ?? terms.portOfLoading ?? "?"} → ${terms.placeOfDelivery ?? terms.portOfDischarge ?? "?"}. Перегрузка: ${terms.transhipment === "prohibited" ? "запрещена" : terms.transhipment === "allowed" ? "разрешена" : "не указано"}. Частичные отгрузки: ${terms.partialShipments === "prohibited" ? "запрещены — одна машина/партия" : terms.partialShipments === "allowed" ? "разрешены" : "не указано"}.`,
      uz: `Marshrut: ${terms.placeOfReceipt ?? terms.portOfLoading ?? "?"} → ${terms.placeOfDelivery ?? terms.portOfDischarge ?? "?"}. Qayta yuklash: ${terms.transhipment === "prohibited" ? "taqiqlangan" : terms.transhipment === "allowed" ? "ruxsat" : "ko'rsatilmagan"}. Qisman jo'natish: ${terms.partialShipments === "prohibited" ? "taqiqlangan — bitta partiya" : terms.partialShipments === "allowed" ? "ruxsat" : "ko'rsatilmagan"}.`,
      en: `Route: ${terms.placeOfReceipt ?? terms.portOfLoading ?? "?"} → ${terms.placeOfDelivery ?? terms.portOfDischarge ?? "?"}. Transhipment: ${terms.transhipment ?? "not stated"}. Partial shipments: ${terms.partialShipments ?? "not stated"}.`,
    },
    book.date,
    { responsible: "logistics", dateBasis: book.basis },
  );

  // 4. documents per LC list
  const required = terms.requiredDocuments.length
    ? terms.requiredDocuments
    : (["INVOICE", "PACKING_LIST", TRANSPORT_DOC[opts.deal.transportMode] ?? "CMR"] as DocType[]).map((t, i) => ({
        id: `default${i}`,
        docType: t,
        description: docTypeName(t, lang),
        originals: null,
        copies: null,
        issuer: null,
        mustReference: [],
        mustBeSigned: null,
        page: null,
        quote: null,
      }));
  const seenTypes = new Set<DocType>();
  for (const rd of required) {
    if (seenTypes.has(rd.docType)) continue;
    seenTypes.add(rd.docType);
    const done = present.has(rd.docType) ? ("done" as const) : undefined;
    const quote = lcQuote(rd.description);
    if (rd.docType === "CERT_ORIGIN") {
      const c = before(shipBase, 5);
      add(
        "certificate",
        { ru: "Получить сертификат происхождения", uz: "Kelib chiqish sertifikatini olish", en: "Obtain the certificate of origin" },
        {
          ru: `LC: «${quote}». ${rd.issuer ? `Выдаёт: ${rd.issuer}. ` : ""}ТПП Узбекистана оформляет сертификат обычно за 1–3 рабочих дня; нужен номер счёта${rd.mustReference.includes("invoice_number") ? " — он должен быть указан в сертификате" : ""}.`,
          uz: `LC: «${quote}». ${rd.issuer ? `Beradi: ${rd.issuer}. ` : ""}O'zbekiston SSP sertifikatni odatda 1–3 ish kunida rasmiylashtiradi; hisob raqami kerak${rd.mustReference.includes("invoice_number") ? " — u sertifikatda ko'rsatilishi shart" : ""}.`,
          en: `LC: "${quote}". ${rd.issuer ? `Issued by: ${rd.issuer}. ` : ""}The CCI of Uzbekistan usually issues it in 1–3 working days; the invoice number is needed${rd.mustReference.includes("invoice_number") ? " and must appear on the certificate" : ""}.`,
        },
        c.date,
        { responsible: "manager", docType: "CERT_ORIGIN", dateBasis: c.basis, status: done },
      );
    } else if (rd.docType === "INVOICE" || rd.docType === "PACKING_LIST") {
      const p = before(shipBase, 3);
      add(
        "document_prep",
        rd.docType === "INVOICE"
          ? { ru: "Подготовить коммерческий счёт", uz: "Tijorat hisobini tayyorlash", en: "Prepare the commercial invoice" }
          : { ru: "Подготовить упаковочный лист", uz: "Qadoqlash varaqasini tayyorlash", en: "Prepare the packing list" },
        rd.docType === "INVOICE"
          ? {
              ru: `LC: «${quote}». Описание товара — дословно как в LC («${terms.goodsDescription ?? "—"}»), сумма не больше ${amountText(terms, lang)}.${rd.originals ? ` Оригиналов: ${rd.originals}.` : ""}`,
              uz: `LC: «${quote}». Tovar tavsifi — LC dagidek so'zma-so'z («${terms.goodsDescription ?? "—"}»), summa ${amountText(terms, lang)} dan oshmasin.${rd.originals ? ` Asl nusxalar: ${rd.originals}.` : ""}`,
              en: `LC: "${quote}". Goods description word for word as in the LC ("${terms.goodsDescription ?? "—"}"), amount not above ${amountText(terms, lang)}.${rd.originals ? ` Originals: ${rd.originals}.` : ""}`,
            }
          : {
              ru: `LC: «${quote}». Проверьте: коробки × штук в коробке = итог; нетто ≤ брутто; ссылка на номер счёта.`,
              uz: `LC: «${quote}». Tekshiring: qutilar × qutidagi dona = jami; sof ≤ yalpi; hisob raqamiga havola.`,
              en: `LC: "${quote}". Check: cartons × pcs per carton = total; net ≤ gross; invoice number reference.`,
            },
        p.date,
        { responsible: rd.docType === "INVOICE" ? "accountant" : "warehouse", docType: rd.docType, dateBasis: p.basis, status: done },
      );
    } else if (["CMR", "BILL_OF_LADING", "AIR_WAYBILL"].includes(rd.docType)) {
      // transport doc task is added after the shipment milestone
    } else {
      const p = before(shipBase, 5);
      add(
        "document_prep",
        { ru: `Подготовить: ${docTypeName(rd.docType, lang)}`, uz: `Tayyorlash: ${docTypeName(rd.docType, lang)}`, en: `Prepare: ${docTypeName(rd.docType, lang)}` },
        { ru: `LC: «${quote}».`, uz: `LC: «${quote}».`, en: `LC: "${quote}".` },
        p.date,
        { responsible: rd.issuer ? "issuer" : "manager", docType: rd.docType, dateBasis: p.basis, status: done },
      );
    }
  }

  // 5. shipment (hard, never shifted)
  if (latest) {
    add(
      "shipment",
      { ru: "Последний день отгрузки", uz: "Oxirgi jo'natish kuni", en: "Latest shipment date" },
      {
        ru: "Дата включительно. Перевозчик должен принять груз не позже этого дня; дата не переносится даже на выходных.",
        uz: "Shu kun ham kiradi. Tashuvchi yukni shu kundan kechiktirmay qabul qilishi kerak; sana dam olish kunlarida ham ko'chirilmaydi.",
        en: "Inclusive. The carrier must take over the goods by this day; it is not extended for weekends.",
      },
      latest,
      {
        hard: true,
        responsible: "logistics",
        dateBasis: actual
          ? pick(lang, {
              ru: `условие LC · отгружено ${formatDayMonth(actual)}`,
              uz: `LC sharti · ${formatDayMonth(actual)} da jo'natilgan`,
              en: `LC term · shipped on ${formatDayMonth(actual)}`,
            })
          : pick(lang, { ru: "условие LC", uz: "LC sharti", en: "LC term" }),
        // the transport document proves shipment on or before the latest date → the milestone is met (CF-3)
        status: actual && actual <= latest ? "done" : undefined,
      },
    );
  }

  // 6. transport document on shipment day
  const transportType = required.find((r) => ["CMR", "BILL_OF_LADING", "AIR_WAYBILL"].includes(r.docType))?.docType ?? TRANSPORT_DOC[opts.deal.transportMode] ?? "CMR";
  const shipDay = actual ?? planned ?? latest;
  add(
    "transport_doc",
    { ru: `Получить ${RU_TRANSPORT_ACC[transportType] ?? docTypeName(transportType, lang)}`, uz: `${docTypeName(transportType, lang)} olish`, en: `Obtain the ${docTypeName(transportType, lang)}` },
    {
      ru: "В день отгрузки: проверьте дату принятия груза, места принятия и назначения, число мест, брутто, подпись и отметку перевозчика.",
      uz: "Jo'natish kunida: yuk qabul qilingan sana, qabul va manzil joylari, joylar soni, yalpi og'irlik, tashuvchi imzosi va belgisini tekshiring.",
      en: "On shipment day: check the date of taking over, places of receipt and delivery, packages, gross weight, carrier signature and mark.",
    },
    shipDay,
    {
      responsible: "logistics",
      docType: transportType,
      dateBasis: actual ? pick(lang, { ru: "фактическая отгрузка", uz: "haqiqiy jo'natish", en: "actual shipment" }) : planned ? pick(lang, { ru: "плановая отгрузка", uz: "rejali jo'natish", en: "planned shipment" }) : pick(lang, { ru: "последняя дата отгрузки", uz: "oxirgi jo'natish sanasi", en: "latest shipment date" }),
      status: present.has(transportType) ? "done" : undefined,
    },
  );

  // 7. precheck, presentation, expiry
  const rec = dl.recommendedPresentationDate;
  if (rec) {
    const pre = softShift(addDays(rec, -2), opts.today).date;
    add(
      "precheck",
      { ru: "Проверить комплект в Aniq", uz: "To'plamni Aniq da tekshirish", en: "Check the set in Aniq" },
      {
        ru: "Загрузите все документы и запустите сверку. Исправления — только новой версией документа.",
        uz: "Barcha hujjatlarni yuklang va tekshiruvni ishga tushiring. Tuzatishlar — faqat hujjatning yangi versiyasi bilan.",
        en: "Upload all documents and run the check. Corrections only via a new document version.",
      },
      pre,
      { responsible: "manager", dateBasis: `${formatDayMonth(rec)} − 2 ${d}` },
    );
    add(
      "presentation",
      { ru: "Подать документы в банк", uz: "Hujjatlarni bankka topshirish", en: "Present documents to the bank" },
      {
        ru: `${dl.basis}.${dl.warnings.length ? " " + dl.warnings.join(" ") : ""}`,
        uz: `${dl.basis}.${dl.warnings.length ? " " + dl.warnings.join(" ") : ""}`,
        en: `${dl.basis}.${dl.warnings.length ? " " + dl.warnings.join(" ") : ""}`,
      },
      rec,
      { hard: true, responsible: "manager", dateBasis: dl.basis },
    );
  }
  if (dl.expiryDate) {
    add(
      "expiry",
      { ru: "Истечение аккредитива", uz: "Akkreditiv muddati tugashi", en: "LC expiry" },
      {
        ru: `Последний день действия LC${terms.expiryPlace ? ` (место: ${terms.expiryPlace})` : ""}. После этой даты документы не принимаются.`,
        uz: `LC amal qilishining oxirgi kuni${terms.expiryPlace ? ` (joy: ${terms.expiryPlace})` : ""}. Bu sanadan keyin hujjatlar qabul qilinmaydi.`,
        en: `Last day of LC validity${terms.expiryPlace ? ` (place: ${terms.expiryPlace})` : ""}. No presentation after this date.`,
      },
      dl.expiryDate,
      { hard: true, responsible: "bank", dateBasis: pick(lang, { ru: "условие LC", uz: "LC sharti", en: "LC term" }) },
    );
  }

  // 8. payment (informational)
  if (rec) {
    const deferred = terms.paymentTerms === "deferred" && terms.deferredDays ? terms.deferredDays : null;
    const pay = deferred ? addDays(dl.shipmentDate ?? rec, deferred) : addWorkingDays(rec, 5);
    add(
      "payment",
      { ru: "Ожидаемая оплата", uz: "Kutilayotgan to'lov", en: "Expected payment" },
      {
        ru: "У банка до 5 банковских дней на проверку (ст. 14(b) UCP 600). Это срок проверки, а не обещание зачисления денег.",
        uz: "Bankda tekshirish uchun 5 bank kunigacha vaqt bor (UCP 600 14(b)). Bu tekshirish muddati, pul tushishi va'dasi emas.",
        en: "The bank has up to 5 banking days to examine (UCP 600 art. 14(b)). That is an examination period, not a promise of crediting.",
      },
      pay,
      {
        responsible: "accountant",
        dateBasis: deferred ? `+ ${deferred} ${d}` : `${formatDayMonth(rec)} + 5 ${pick(lang, { ru: "банк. дн.", uz: "bank kuni", en: "banking days" })}`,
      },
    );
  }

  // 9. repatriation (informational)
  if (shipDay) {
    add(
      "repatriation",
      { ru: "Срок репатриации валютной выручки", uz: "Valyuta tushumini repatriatsiya qilish muddati", en: "Export proceeds repatriation" },
      {
        ru: "Ориентир: 180 дней от отгрузки. Уточните дату ГТД — срок считается от неё.",
        uz: "Mo'ljal: jo'natishdan 180 kun. BYD sanasini aniqlang — muddat undan hisoblanadi.",
        en: "Guide: 180 days from shipment. Confirm the customs declaration date — the period runs from it.",
      },
      addDays(shipDay, 180),
      { responsible: "accountant", dateBasis: `${formatDayMonth(shipDay)} + 180 ${d}` },
    );
  }

  // order by date (undated last), stable
  const sorted = tasks
    .map((t, i) => ({ t, i }))
    .sort((a, b) => {
      const da = a.t.dueDate ?? "9999-12-31";
      const db = b.t.dueDate ?? "9999-12-31";
      return da < db ? -1 : da > db ? 1 : a.i - b.i;
    })
    .map(({ t }, i) => ({ ...t, order: i }));
  return sorted;
}

