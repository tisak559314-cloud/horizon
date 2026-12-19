/** Rules 01 (LC version & amendments) and 02 (document set). */
import type { DocType, Finding } from "../../types";
import { changedFields } from "../terms";
import { type Ctx, docLabel, docsOf, factRef, lcRef, mk } from "../context";
import { docTypeName, fieldName, pick, T } from "../messages";

const NOT_COVERED: DocType[] = ["BILL_OF_LADING", "AIR_WAYBILL"];
const STANDARD: DocType[] = ["INVOICE", "PACKING_LIST", "CMR", "CERT_ORIGIN"];

export function rule01(ctx: Ctx): Finding[] {
  const { lang } = ctx;
  const terms = ctx.terms!;
  const unconfirmed = !ctx.input.lcConfirmed;
  const unconfirmedNote = unconfirmed
    ? " " +
      pick(lang, {
        ru: "Условия LC извлечены автоматически и ещё не подтверждены человеком — подтвердите их на вкладке аккредитива.",
        uz: "LC shartlari avtomatik ajratilgan va hali inson tomonidan tasdiqlanmagan — ularni akkreditiv bo'limida tasdiqlang.",
        en: "LC terms were extracted automatically and are not confirmed by a person yet — confirm them on the LC tab.",
      })
    : "";
  const appliedNums = ctx.applied.map((a) => a.number);
  const rejectedNote = ctx.rejected.length
    ? " " +
      pick(lang, {
        ru: `Отклонённые изменения (№${ctx.rejected.map((a) => a.number).join(", №")}) не применяются.`,
        uz: `Rad etilgan o'zgartirishlar (№${ctx.rejected.map((a) => a.number).join(", №")}) qo'llanilmaydi.`,
        en: `Rejected amendments (No. ${ctx.rejected.map((a) => a.number).join(", ")}) are not applied.`,
      })
    : "";

  if (ctx.pending.length) {
    const lines = ctx.pending.map((a) => {
      const fields = changedFields(a).map((f) => fieldName(f, lang)).join(", ");
      return pick(lang, { ru: `№${a.number}: ${fields}`, uz: `№${a.number}: ${fields}`, en: `No. ${a.number}: ${fields}` });
    });
    return [
      mk("01", "LC", {
        status: "needs_review",
        severity: "major",
        title: pick(lang, {
          ru: `Изменение LC не подтверждено (${ctx.pending.map((a) => "№" + a.number).join(", ")})`,
          uz: `LC o'zgartirishi tasdiqlanmagan (${ctx.pending.map((a) => "№" + a.number).join(", ")})`,
          en: `LC amendment not confirmed (${ctx.pending.map((a) => "No. " + a.number).join(", ")})`,
        }),
        message:
          pick(lang, {
            ru: `Есть изменения со статусом «ожидает»: ${lines.join("; ")}. Последнее письмо не считается принятым изменением автоматически; зависимые выводы остановлены.`,
            uz: `"Kutilmoqda" holatidagi o'zgartirishlar bor: ${lines.join("; ")}. Oxirgi xat avtomatik qabul qilingan o'zgartirish hisoblanmaydi; bog'liq xulosalar to'xtatildi.`,
            en: `Amendments pending: ${lines.join("; ")}. The latest letter is not treated as an accepted amendment; dependent conclusions are on hold.`,
          }) + rejectedNote + unconfirmedNote,
        action: T.blockedAction(lang),
        responsible: "manager",
        details: {
          reason: "pending_amendment",
          pending: ctx.pending.map((a) => ({ id: a.id, number: a.number, fields: changedFields(a) })),
          applied: appliedNums,
          unconfirmed: unconfirmed || undefined,
        },
        refs: [lcRef(ctx, "lcNumber", terms.lcNumber)],
      }),
    ];
  }
  return [
    mk("01", "LC", {
      status: "ok",
      title: pick(lang, { ru: "Редакция LC определена", uz: "LC tahriri aniqlandi", en: "LC version identified" }),
      message:
        pick(lang, {
          ru: `Проверка выполнена по ${ctx.lcVersionLabel}. Ожидающих изменений нет.`,
          uz: `Tekshiruv ${ctx.lcVersionLabel} bo'yicha bajarildi. Kutilayotgan o'zgartirishlar yo'q.`,
          en: `Checked against ${ctx.lcVersionLabel}. No pending amendments.`,
        }) + rejectedNote + unconfirmedNote,
      details: { applied: appliedNums, unconfirmed: unconfirmed || undefined, lcVersion: ctx.lcVersionLabel },
      refs: [lcRef(ctx, "lcNumber", terms.lcNumber)],
    }),
  ];
}

export function rule02(ctx: Ctx): Finding[] {
  const { lang } = ctx;
  const terms = ctx.terms!;
  const out: Finding[] = [];
  const presentTypes = new Set(ctx.docs.map((d) => d.docType));

  for (const rd of terms.requiredDocuments) {
    const docs = docsOf(ctx, rd.docType);
    ctx.required.push({
      requiredDocumentId: rd.id,
      docType: rd.docType,
      description: rd.description,
      present: docs.length > 0,
      documentVersionId: docs[0]?.versionId ?? null,
    });
    const originals = [
      rd.originals != null ? pick(lang, { ru: `оригиналов: ${rd.originals}`, uz: `asl nusxa: ${rd.originals}`, en: `originals: ${rd.originals}` }) : null,
      rd.copies != null ? pick(lang, { ru: `копий: ${rd.copies}`, uz: `nusxa: ${rd.copies}`, en: `copies: ${rd.copies}` }) : null,
    ].filter(Boolean);
    if (originals.length) ctx.manualChecks.push(`${docTypeName(rd.docType, lang)}: ${originals.join(", ")} — ${pick(lang, { ru: "сверьте по оригиналам", uz: "asl nusxalar bo'yicha tekshiring", en: "verify against originals" })}`);

    if (NOT_COVERED.includes(rd.docType)) {
      const reason = pick(lang, {
        ru: "Первая версия проверяет только автомобильную отгрузку (CMR). Морской и авиадокумент — ручная проверка.",
        uz: "Birinchi versiya faqat avtomobil jo'natmasini (CMR) tekshiradi. Dengiz va avia hujjat — qo'lda tekshiriladi.",
        en: "Version 1 checks road shipments (CMR) only. Sea and air transport documents need a manual check.",
      });
      ctx.notCovered.push({ docType: rd.docType, reason });
    }
    if (!docs.length) {
      ctx.missing.push(rd.docType);
      out.push(
        mk("02", rd.id, {
          status: "discrepancy",
          severity: "critical",
          title: pick(lang, {
            ru: `Нет документа: ${docTypeName(rd.docType, lang)}`,
            uz: `Hujjat yo'q: ${docTypeName(rd.docType, lang)}`,
            en: `Missing document: ${docTypeName(rd.docType, lang)}`,
          }),
          message: pick(lang, {
            ru: `${ctx.lcVersionLabel} требует: «${rd.description}». Файл в комплекте не найден. Комплект нельзя считать полностью проверенным.`,
            uz: `${ctx.lcVersionLabel} talab qiladi: «${rd.description}». To'plamda fayl topilmadi. To'plamni to'liq tekshirilgan deb hisoblab bo'lmaydi.`,
            en: `${ctx.lcVersionLabel} requires: "${rd.description}". No file in the set. The set cannot be considered fully checked.`,
          }),
          action: pick(lang, {
            ru: "Загрузите документ или отметьте, что он подаётся в банк отдельно.",
            uz: "Hujjatni yuklang yoki u bankka alohida topshirilishini belgilang.",
            en: "Upload the document or mark that it is presented to the bank separately.",
          }),
          responsible: rd.docType === "CERT_ORIGIN" ? "issuer" : rd.docType === "CMR" ? "logistics" : "manager",
          requirementQuote: rd.quote ?? rd.description,
          details: { expected: rd.docType, actual: null, requiredDocumentId: rd.id },
          refs: [lcRef(ctx, "requiredDocuments", rd.description, rd.quote ?? rd.description)],
        }),
      );
    } else if (NOT_COVERED.includes(rd.docType)) {
      out.push(
        mk("02", rd.id, {
          status: "needs_review",
          title: pick(lang, { ru: "Ручная проверка документа", uz: "Hujjatni qo'lda tekshirish", en: "Manual document check" }),
          message: ctx.notCovered[ctx.notCovered.length - 1].reason,
          responsible: "specialist",
          requirementQuote: rd.description,
          details: { reason: "not_covered" },
          refs: docs.map((d) => factRef(d, null)),
        }),
      );
    }
  }

  // documents presented but not required
  for (const d of ctx.docs) {
    if (terms.requiredDocuments.some((rd) => rd.docType === d.docType)) continue;
    if (NOT_COVERED.includes(d.docType)) {
      ctx.notCovered.push({
        docType: d.docType,
        reason: pick(lang, {
          ru: "Морской и авиадокумент в первой версии проверяются вручную.",
          uz: "Dengiz va avia hujjatlari birinchi versiyada qo'lda tekshiriladi.",
          en: "Sea and air transport documents are checked manually in version 1.",
        }),
      });
    }
    out.push(
      mk("02", `extra:${d.docType}:${d.documentKey}`, {
        status: "not_applicable",
        title: pick(lang, {
          ru: `${d.label}: не требуется по LC`,
          uz: `${d.label}: LC bo'yicha talab qilinmaydi`,
          en: `${d.label}: not required by the LC`,
        }),
        message: pick(lang, {
          ru: `${docTypeName(d.docType, lang)} ${docLabel(d)} не входит в список документов ${ctx.lcVersionLabel}. Банк может не рассматривать непредусмотренный документ (ст. 14(g) UCP 600).`,
          uz: `${docTypeName(d.docType, lang)} ${docLabel(d)} ${ctx.lcVersionLabel} hujjatlar ro'yxatiga kirmaydi. Bank ko'zda tutilmagan hujjatni ko'rib chiqmasligi mumkin (UCP 600 14(g)).`,
          en: `${docTypeName(d.docType, lang)} ${docLabel(d)} is not in the document list of ${ctx.lcVersionLabel}. The bank may disregard a document not called for (UCP 600 art. 14(g)).`,
        }),
        details: { reason: "not_required", lcVersion: ctx.lcVersionLabel },
        refs: [factRef(d, null)],
      }),
    );
  }

  // standard types neither required nor presented → excluded with the LC version named
  for (const t of STANDARD) {
    if (terms.requiredDocuments.some((rd) => rd.docType === t) || presentTypes.has(t)) continue;
    if (t === "CMR" && ctx.input.deal.transportMode !== "road") continue;
    out.push(
      mk("02", t, {
        status: "not_applicable",
        title: pick(lang, {
          ru: `${docTypeName(t, lang)}: не требуется`,
          uz: `${docTypeName(t, lang)}: talab qilinmaydi`,
          en: `${docTypeName(t, lang)}: not required`,
        }),
        message: pick(lang, {
          ru: `Проверка исключена: ${ctx.lcVersionLabel} не требует этот документ, и он не загружен.`,
          uz: `Tekshiruv chiqarildi: ${ctx.lcVersionLabel} bu hujjatni talab qilmaydi va u yuklanmagan.`,
          en: `Check excluded: ${ctx.lcVersionLabel} does not call for this document and none was uploaded.`,
        }),
        details: { reason: `not_required_by:${ctx.lcVersionLabel}`, lcVersion: ctx.lcVersionLabel },
      }),
    );
  }

  const missingCount = out.filter((f) => f.status === "discrepancy").length;
  if (!missingCount && terms.requiredDocuments.length) {
    out.unshift(
      mk("02", "set", {
        status: "ok",
        title: pick(lang, { ru: "Комплект полный", uz: "To'plam to'liq", en: "Document set complete" }),
        message: pick(lang, {
          ru: `Все документы из списка ${ctx.lcVersionLabel} загружены: ${terms.requiredDocuments.map((r) => docTypeName(r.docType, lang)).join(", ")}.`,
          uz: `${ctx.lcVersionLabel} ro'yxatidagi barcha hujjatlar yuklangan: ${terms.requiredDocuments.map((r) => docTypeName(r.docType, lang)).join(", ")}.`,
          en: `All documents listed in ${ctx.lcVersionLabel} are uploaded: ${terms.requiredDocuments.map((r) => docTypeName(r.docType, lang)).join(", ")}.`,
        }),
        details: { required: terms.requiredDocuments.length },
      }),
    );
  } else if (!terms.requiredDocuments.length) {
    ctx.unreadable = true;
    out.unshift(
      mk("02", "set", {
        status: "needs_review",
        severity: "major",
        title: pick(lang, { ru: "Список документов LC не найден", uz: "LC hujjatlar ro'yxati topilmadi", en: "LC document list not found" }),
        message: T.lcTermMissing(lang, "requiredDocuments"),
        responsible: "manager",
        details: { reason: "no_required_documents" },
      }),
    );
  }
  return out;
}
