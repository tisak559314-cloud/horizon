/**
 * Document builder ("Конструктор"). Deterministic template first: headers from the LC + user input, goods
 * description copied VERBATIM from the LC, quantities/amounts computed in code (decimal.js). An optional AI pass
 * may only add notes — it never touches numbers, header values or lines.
 */
import Decimal from "decimal.js";
import type { DocType, DraftDocType, DraftDocument, DraftInput, DraftLine, ExtractedFact, FieldKey, LcTerms, Lang, RequiredDocument } from "@/lib/types";
import { aiEnabled, aiParse, UNTRUSTED_DATA_RULES } from "./client";
import { DraftNotesSchema } from "./schemas";
import { docTypeName } from "./summary";
import { fmtDateRu, fmtDocDate, fmtInt, fmtMoney, isIsoDate, isoDatesToDmy, L, makeFact, readCurrency } from "./util";

/** Printed header labels (English — documents are presented to the bank in English). Also used by draftToFacts. */
export const DRAFT_LABELS = {
  seller: "Seller / Exporter",
  buyer: "Buyer / Applicant",
  consignee: "Consignee",
  sender: "Sender",
  lcNo: "Documentary credit No.",
  issuingBank: "Issuing bank",
  invoiceNo: "Invoice No.",
  invoiceDate: "Invoice date",
  incoterms: "Terms of delivery",
  origin: "Country of origin",
  dispatch: "Place of taking in charge / dispatch",
  destination: "Place of delivery / final destination",
  payment: "Terms of payment",
  marks: "Shipping marks",
  goods: "Description of goods",
  carrier: "Carrier",
  vehicle: "Vehicle registration No.",
  shipmentDate: "Date of taking over / shipment",
  to: "To",
  issuer: "Issuing authority",
  docsAttached: "Documents attached",
  transport: "Means of transport and route",
  amountDrawn: "Amount drawn",
  packaging: "Method of packing",
} as const;

export const TOTAL_LABELS = {
  quantity: "Total quantity",
  amount: "Total amount",
  packages: "Total packages",
  net: "Total net weight",
  gross: "Total gross weight",
} as const;

const TITLES: Record<DraftDocType, string> = {
  INVOICE: "COMMERCIAL INVOICE",
  PACKING_LIST: "PACKING LIST",
  CERT_ORIGIN_APPLICATION: "APPLICATION FOR CERTIFICATE OF ORIGIN",
  CMR_INSTRUCTIONS: "INSTRUCTIONS TO CARRIER (CMR)",
  COVER_LETTER: "COVERING LETTER - PRESENTATION OF DOCUMENTS",
};

function partyText(p: { name: string | null; address: string | null }): string {
  return [p.name, p.address].filter(Boolean).join("\n");
}

function findRequired(terms: LcTerms, type: DocType): RequiredDocument | undefined {
  return terms.requiredDocuments.find((d) => d.docType === type);
}

/** Origin country: only from the LC wording (goods / conditions / CO requirement); else the beneficiary's country. */
function originFrom(terms: LcTerms): { value: string | null; fromLc: boolean } {
  const texts = [terms.goodsDescription ?? "", ...terms.additionalConditions.map((c) => c.text), ...terms.requiredDocuments.map((d) => d.description)];
  for (const t of texts) {
    const m = /(?:COUNTRY OF ORIGIN|ORIGIN)\s*:\s*([A-Z][A-Z ]{2,40})/i.exec(t) ?? /GOODS (?:ARE )?OF ([A-Z][A-Z ]{2,30}) ORIGIN/i.exec(t);
    if (m) return { value: m[1].trim().toUpperCase(), fromLc: true };
  }
  if (/UZBEKISTAN/i.test(texts.join(" "))) return { value: "UZBEKISTAN", fromLc: true };
  const c = terms.beneficiary.country ?? (terms.beneficiary.address?.split(",").pop()?.trim() || null);
  return { value: c ? c.toUpperCase() : null, fromLc: false };
}

function paymentText(terms: LcTerms): string {
  switch (terms.paymentTerms) {
    case "sight": return "Documentary credit, payment at sight";
    case "deferred": return `Documentary credit, deferred payment${terms.deferredDays ? ` ${terms.deferredDays} days` : ""}`;
    case "acceptance": return `Documentary credit, acceptance${terms.deferredDays ? ` ${terms.deferredDays} days` : ""}`;
    case "negotiation": return "Documentary credit, by negotiation";
    case "mixed": return "Documentary credit, mixed payment";
    default: return "Documentary credit";
  }
}

interface Computed {
  quantity: number | null;
  pkgQuantity: number | null;
  unitPrice: number | null;
  amount: number | null;
  cartons: number | null;
  net: number | null;
  gross: number | null;
}

function compute(terms: LcTerms, input: DraftInput): Computed {
  const pk = input.packages ?? [];
  const pkgQuantity = pk.length ? pk.reduce((s, p) => s.plus(new Decimal(p.cartons || 0).times(p.pcsPerCarton || 0)), new Decimal(0)).toNumber() : null;
  const cartons = pk.length ? pk.reduce((s, p) => s.plus(p.cartons || 0), new Decimal(0)).toNumber() : null;
  const quantity = input.quantity ?? pkgQuantity ?? terms.quantity ?? null;
  const unitPrice = input.unitPrice ?? terms.unitPrice ?? null;
  const amount = quantity != null && unitPrice != null ? new Decimal(quantity).times(unitPrice).toDecimalPlaces(2).toNumber() : null;
  const sumOpt = (k: "netWeightKg" | "grossWeightKg") =>
    pk.length && pk.every((p) => p[k] != null) ? pk.reduce((s, p) => s.plus(p[k] as number), new Decimal(0)).toNumber() : null;
  const net = input.netWeightKg ?? sumOpt("netWeightKg");
  const gross = input.grossWeightKg ?? sumOpt("grossWeightKg");
  return { quantity, pkgQuantity, unitPrice, amount, cartons, net, gross };
}

type DraftCore = Omit<DraftDocument, "id" | "dealId" | "createdAt" | "attachedDocumentVersionId" | "warnings">;

export function buildDraftTemplate(docType: DraftDocType, terms: LcTerms, input: DraftInput, lang: Lang): DraftCore {
  const c = compute(terms, input);
  const goods = terms.goodsDescription ?? "";
  const unit = (terms.quantityUnit ?? "PCS").toUpperCase();
  const cur = terms.currency ?? "";
  const origin = originFrom(terms);
  const header: Array<{ label: string; value: string }> = [];
  const add = (label: string, value: string | null | undefined) => {
    if (value != null && String(value).trim() !== "") header.push({ label, value: String(value) });
  };
  const lines: DraftLine[] = [];
  const totals: Array<{ label: string; value: string }> = [];
  const statements: string[] = [];
  const notes: string[] = [];
  let footer: string | null = null;
  const seller = partyText(terms.beneficiary);
  const buyer = partyText(terms.applicant);
  const sellerName = terms.beneficiary.name ?? "";
  const pk = input.packages ?? [];
  const date = isIsoDate(input.docDate) ? input.docDate : null;

  const n = (ru: string, uz: string, en: string) => notes.push(L(lang, { ru, uz, en }));

  // ── common notes about what was taken from the LC ──
  if (goods) n(`Описание товара скопировано дословно из аккредитива: «${goods}».`, `Tovar tavsifi akkreditivdan so'zma-so'z ko'chirildi: «${goods}».`, `Goods description copied verbatim from the LC: "${goods}".`);
  if (terms.lcNumber) n(`Номер аккредитива ${terms.lcNumber} взят из LC.`, `Akkreditiv raqami ${terms.lcNumber} LC'dan olindi.`, `LC number ${terms.lcNumber} taken from the LC.`);
  if (!goods) n("В условиях LC нет описания товара — заполните его дословно по аккредитиву.", "LC shartlarida tovar tavsifi yo'q — uni akkreditiv bo'yicha so'zma-so'z to'ldiring.", "The LC terms have no goods description — fill it in exactly as worded in the LC.");

  const rd = (t: DocType) => findRequired(terms, t);

  switch (docType) {
    case "INVOICE": {
      add(DRAFT_LABELS.seller, seller);
      add(DRAFT_LABELS.buyer, buyer);
      add(DRAFT_LABELS.lcNo, terms.lcNumber);
      add(DRAFT_LABELS.issuingBank, terms.issuingBank);
      add(DRAFT_LABELS.incoterms, terms.incoterms);
      add(DRAFT_LABELS.origin, origin.value);
      add(DRAFT_LABELS.dispatch, terms.placeOfReceipt ?? terms.portOfLoading);
      add(DRAFT_LABELS.destination, terms.placeOfDelivery ?? terms.portOfDischarge);
      add(DRAFT_LABELS.payment, paymentText(terms));
      add(DRAFT_LABELS.marks, input.marks);
      if (pk.length > 1 && pk.some((p) => p.description)) {
        for (const p of pk) {
          const q = new Decimal(p.cartons).times(p.pcsPerCarton).toNumber();
          lines.push({ description: p.description || goods, quantity: q, unit, unitPrice: c.unitPrice, amount: c.unitPrice != null ? new Decimal(q).times(c.unitPrice).toDecimalPlaces(2).toNumber() : null });
        }
      } else {
        lines.push({ description: goods, quantity: c.quantity, unit, unitPrice: c.unitPrice, amount: c.amount });
      }
      const totalQ = lines.every((l) => l.quantity != null) ? lines.reduce((s, l) => s.plus(l.quantity!), new Decimal(0)).toNumber() : null;
      const totalA = lines.every((l) => l.amount != null) ? lines.reduce((s, l) => s.plus(l.amount!), new Decimal(0)).toDecimalPlaces(2).toNumber() : null;
      if (totalQ != null) totals.push({ label: TOTAL_LABELS.quantity, value: `${fmtInt(totalQ)} ${unit}` });
      if (totalA != null) totals.push({ label: TOTAL_LABELS.amount, value: `${cur} ${fmtMoney(totalA)}`.trim() });
      const req = rd("INVOICE");
      if (req) {
        const cert = /CERTIFY(?:ING)?\s+(?:THAT\s+)?(.+?)(?:\.|$)/i.exec(req.description);
        if (cert) statements.push(`WE HEREBY CERTIFY THAT ${cert[1].trim().toUpperCase()}.`);
        else if (/\bORIGIN\b/i.test(req.description) && origin.value) statements.push(`WE HEREBY CERTIFY THAT THE GOODS ARE OF ${origin.value} ORIGIN.`);
        if (req.originals) n(`LC требует ${req.originals} оригинал(а) счёта.`, `LC hisobning ${req.originals} ta asl nusxasini talab qiladi.`, `The LC requires ${req.originals} original(s) of the invoice.`);
        if (req.mustBeSigned) n("Счёт должен быть подписан — подпишите распечатку.", "Hisob imzolangan bo'lishi kerak — chop etilgan nusxani imzolang.", "The invoice must be signed — sign the printout.");
      }
      if (c.amount != null && terms.amount != null && c.amount > terms.amount && !terms.amountTolerancePct) {
        n(`Сумма ${fmtMoney(c.amount)} больше суммы аккредитива ${fmtMoney(terms.amount)} — проверьте количество и цену.`, `Summa ${fmtMoney(c.amount)} akkreditiv summasidan ${fmtMoney(terms.amount)} katta — miqdor va narxni tekshiring.`, `Amount ${fmtMoney(c.amount)} exceeds the LC amount ${fmtMoney(terms.amount)} — check quantity and price.`);
      }
      footer = `For and on behalf of ${sellerName}\nAuthorized signature: ______________________`;
      break;
    }
    case "PACKING_LIST": {
      add(DRAFT_LABELS.seller, seller);
      add(DRAFT_LABELS.buyer, buyer);
      add(DRAFT_LABELS.invoiceNo, input.invoiceNumber);
      add(DRAFT_LABELS.lcNo, terms.lcNumber);
      add(DRAFT_LABELS.goods, goods);
      add(DRAFT_LABELS.marks, input.marks);
      for (const p of pk) {
        const q = new Decimal(p.cartons || 0).times(p.pcsPerCarton || 0).toNumber();
        lines.push({
          description: p.description || goods,
          quantity: q,
          unit,
          unitPrice: null,
          amount: null,
          cartons: p.cartons,
          pcsPerCarton: p.pcsPerCarton,
          netWeightKg: p.netWeightKg ?? null,
          grossWeightKg: p.grossWeightKg ?? null,
        });
      }
      if (!pk.length && c.quantity != null) {
        lines.push({ description: goods, quantity: c.quantity, unit, unitPrice: null, amount: null, cartons: null, pcsPerCarton: null, netWeightKg: c.net, grossWeightKg: c.gross });
        n("Не указана упаковка (коробки × штук в коробке) — банк сверит её с количеством.", "Qadoqlash ko'rsatilmagan (qutilar × qutidagi dona) — bank uni miqdor bilan solishtiradi.", "Packing (cartons × pieces per carton) is not given — the bank will compare it with the quantity.");
      }
      if (c.cartons != null) totals.push({ label: TOTAL_LABELS.packages, value: `${fmtInt(c.cartons)} CTN` });
      const q = c.pkgQuantity ?? c.quantity;
      if (q != null) totals.push({ label: TOTAL_LABELS.quantity, value: `${fmtInt(q)} ${unit}` });
      if (c.net != null) totals.push({ label: TOTAL_LABELS.net, value: `${fmtMoney(c.net)} KG` });
      if (c.gross != null) totals.push({ label: TOTAL_LABELS.gross, value: `${fmtMoney(c.gross)} KG` });
      if (c.pkgQuantity != null && input.quantity != null && c.pkgQuantity !== input.quantity) {
        n(`Коробки × штук = ${fmtInt(c.pkgQuantity)}, а указано количество ${fmtInt(input.quantity)}. Проверьте ведомость склада — число не исправлено автоматически.`, `Qutilar × dona = ${fmtInt(c.pkgQuantity)}, ko'rsatilgan miqdor esa ${fmtInt(input.quantity)}. Ombor ro'yxatini tekshiring — raqam avtomatik tuzatilmadi.`, `Cartons × pieces = ${fmtInt(c.pkgQuantity)} but the stated quantity is ${fmtInt(input.quantity)}. Check the warehouse list — the number was not corrected automatically.`);
      }
      if (c.net != null && c.gross != null && c.net > c.gross) n("Вес нетто больше брутто — проверьте веса.", "Netto og'irlik bruttodan katta — og'irliklarni tekshiring.", "Net weight exceeds gross weight — check the weights.");
      const req = rd("PACKING_LIST");
      if (req?.originals) n(`LC требует ${req.originals} оригинал(а) упаковочного листа.`, `LC qadoqlash varaqasining ${req.originals} ta asl nusxasini talab qiladi.`, `The LC requires ${req.originals} original(s) of the packing list.`);
      footer = `For and on behalf of ${sellerName}\nAuthorized signature: ______________________`;
      break;
    }
    case "CERT_ORIGIN_APPLICATION": {
      const req = rd("CERT_ORIGIN");
      add(DRAFT_LABELS.to, req?.issuer ?? "Chamber of Commerce and Industry of Uzbekistan");
      add(DRAFT_LABELS.seller, seller);
      add(DRAFT_LABELS.consignee, buyer);
      add(DRAFT_LABELS.origin, origin.value);
      add(DRAFT_LABELS.transport, [transportWord(terms), [terms.placeOfReceipt ?? terms.portOfLoading, terms.placeOfDelivery ?? terms.portOfDischarge].filter(Boolean).join(" - ")].filter(Boolean).join(", "));
      add(DRAFT_LABELS.invoiceNo, input.invoiceNumber);
      add(DRAFT_LABELS.lcNo, terms.lcNumber);
      add(DRAFT_LABELS.issuer, req?.issuer);
      lines.push({ description: goods, quantity: c.pkgQuantity ?? c.quantity, unit, unitPrice: null, amount: null, cartons: c.cartons, pcsPerCarton: null, netWeightKg: c.net, grossWeightKg: c.gross });
      if (c.cartons != null) totals.push({ label: TOTAL_LABELS.packages, value: `${fmtInt(c.cartons)} CTN` });
      if (c.gross != null) totals.push({ label: TOTAL_LABELS.gross, value: `${fmtMoney(c.gross)} KG` });
      statements.push(`WE REQUEST A CERTIFICATE OF ORIGIN FOR THE GOODS DESCRIBED ABOVE${origin.value ? `, ORIGINATING IN ${origin.value}` : ""}.`);
      if (req?.mustReference.includes("invoice_number")) {
        statements.push(`THE CERTIFICATE MUST INDICATE INVOICE NUMBER ${input.invoiceNumber ?? "[INVOICE No.]"}.`);
        n("LC требует указать номер счёта в сертификате — проверьте, что он совпадает со счётом.", "LC sertifikatda hisob raqamini ko'rsatishni talab qiladi — u hisob bilan mos kelishini tekshiring.", "The LC requires the invoice number on the certificate — make sure it matches the invoice.");
      }
      if (req?.mustReference.includes("lc_number")) statements.push(`THE CERTIFICATE MUST INDICATE DOCUMENTARY CREDIT NUMBER ${terms.lcNumber ?? ""}.`.replace(" .", "."));
      if (req) n(`Требование LC: «${req.description}»`, `LC talabi: «${req.description}»`, `LC requirement: "${req.description}"`);
      if (!origin.fromLc) n("Страна происхождения взята из адреса бенефициара — проверьте.", "Kelib chiqish mamlakati benefitsiar manzilidan olindi — tekshiring.", "Country of origin taken from the beneficiary's address — please check.");
      footer = `Applicant: ${sellerName}\nSignature and company stamp: ______________________`;
      break;
    }
    case "CMR_INSTRUCTIONS": {
      const req = rd("CMR");
      const consignedTo = req ? /CONSIGNED TO (?:THE ORDER OF )?(.+?)(?:[,.]|$)/i.exec(req.description)?.[1]?.trim() : undefined;
      add(DRAFT_LABELS.sender, seller);
      add(DRAFT_LABELS.consignee, consignedTo ? consignedTo : buyer);
      add(DRAFT_LABELS.dispatch, terms.placeOfReceipt ?? terms.portOfLoading);
      add(DRAFT_LABELS.destination, terms.placeOfDelivery ?? terms.portOfDischarge);
      add(DRAFT_LABELS.shipmentDate, input.shipmentDate ? fmtDocDate(input.shipmentDate) : null);
      add(DRAFT_LABELS.docsAttached, [input.invoiceNumber ? `COMMERCIAL INVOICE ${input.invoiceNumber}` : null, "PACKING LIST"].filter(Boolean).join(", "));
      add(DRAFT_LABELS.marks, input.marks);
      add(DRAFT_LABELS.packaging, c.cartons != null ? "CARTONS" : null);
      add(DRAFT_LABELS.carrier, input.carrierName);
      add(DRAFT_LABELS.vehicle, input.vehicleNumber);
      add(DRAFT_LABELS.incoterms, terms.incoterms);
      lines.push({ description: goods, quantity: null, unit: null, unitPrice: null, amount: null, cartons: c.cartons, pcsPerCarton: null, netWeightKg: null, grossWeightKg: c.gross });
      if (c.cartons != null) totals.push({ label: TOTAL_LABELS.packages, value: `${fmtInt(c.cartons)} CTN` });
      if (c.gross != null) totals.push({ label: TOTAL_LABELS.gross, value: `${fmtMoney(c.gross)} KG` });
      if (req && /SIGNED|STAMPED/i.test(req.description)) statements.push("THE CMR MUST BE SIGNED AND STAMPED BY THE CARRIER (BOX 23).");
      if (consignedTo) statements.push(`CONSIGNEE (BOX 2) MUST READ: ${consignedTo.toUpperCase()}.`);
      if (terms.placeOfReceipt) statements.push(`PLACE OF TAKING OVER (BOX 4) MUST BE ${terms.placeOfReceipt.toUpperCase()}.`);
      if (terms.latestShipmentDate) {
        n(`Последняя дата отгрузки по LC — ${fmtDocDate(terms.latestShipmentDate)}: дата в графе 4 CMR не должна быть позже.`, `LC bo'yicha oxirgi jo'natish sanasi — ${fmtDocDate(terms.latestShipmentDate)}: CMR 4-grafasidagi sana undan kech bo'lmasligi kerak.`, `Latest shipment date under the LC is ${fmtDocDate(terms.latestShipmentDate)}: the date in CMR box 4 must not be later.`);
        if (input.shipmentDate && isIsoDate(input.shipmentDate) && input.shipmentDate > terms.latestShipmentDate) {
          n("Планируемая дата отгрузки позже последней даты по LC — нужна поправка к аккредитиву.", "Rejalashtirilgan jo'natish sanasi LC bo'yicha oxirgi sanadan kech — akkreditivga o'zgartirish kerak.", "The planned shipment date is after the LC latest shipment date — an LC amendment is needed.");
        }
      }
      if (terms.transhipment === "prohibited") statements.push("TRANSHIPMENT PROHIBITED.");
      footer = `Sender: ${sellerName}\nSignature and stamp: ______________________`;
      break;
    }
    case "COVER_LETTER": {
      add(DRAFT_LABELS.to, terms.nominatedBank ?? terms.advisingBank);
      add(DRAFT_LABELS.lcNo, terms.lcNumber);
      add(DRAFT_LABELS.issuingBank, terms.issuingBank);
      add(DRAFT_LABELS.seller, seller);
      add(DRAFT_LABELS.buyer, buyer);
      add(DRAFT_LABELS.invoiceNo, input.invoiceNumber);
      if (c.amount != null) add(DRAFT_LABELS.amountDrawn, `${cur} ${fmtMoney(c.amount)}`.trim());
      for (const d of terms.requiredDocuments) {
        lines.push({ description: `${docTypeName(d.docType, "en").toUpperCase()} - ${d.description}`, quantity: d.originals, unit: d.originals != null ? "ORIGINAL(S)" : null, unitPrice: null, amount: d.copies });
      }
      if (!terms.requiredDocuments.length) n("В условиях LC нет списка документов (46A) — добавьте его, чтобы письмо было полным.", "LC shartlarida hujjatlar ro'yxati (46A) yo'q — xat to'liq bo'lishi uchun uni qo'shing.", "The LC terms have no document list (46A) — add it to complete the letter.");
      statements.push(`WE ENCLOSE THE DOCUMENTS LISTED BELOW, PRESENTED UNDER DOCUMENTARY CREDIT ${terms.lcNumber ?? ""}.`.replace("  ", " ").replace(" .", "."));
      statements.push("PLEASE EXAMINE THE DOCUMENTS AND PROCEED IN ACCORDANCE WITH THE TERMS OF THE CREDIT.");
      n("В колонке «Amount» указано число копий, в «Quantity» — число оригиналов, как требует 46A.", "«Amount» ustunida nusxalar soni, «Quantity» ustunida — asl nusxalar soni (46A bo'yicha).", 'The "Quantity" column shows originals and "Amount" shows copies, as required by 46A.');
      if (terms.presentationPeriodDays != null) n(`Документы нужно подать в течение ${terms.presentationPeriodDays} дней после отгрузки, но не позже ${fmtDocDate(terms.expiryDate) || "срока LC"}.`, `Hujjatlar jo'natishdan keyin ${terms.presentationPeriodDays} kun ichida, lekin ${fmtDocDate(terms.expiryDate) || "LC muddati"}dan kechiktirmay topshirilishi kerak.`, `Documents must be presented within ${terms.presentationPeriodDays} days after shipment, and not later than ${fmtDocDate(terms.expiryDate) || "the LC expiry"}.`);
      footer = `${sellerName}\nAuthorized signature: ______________________`;
      break;
    }
  }

  n("Это черновик: цифры посчитаны программой по вашим данным. Перед подписью сверьте с ведомостью склада.", "Bu qoralama: raqamlar dastur tomonidan sizning ma'lumotlaringiz bo'yicha hisoblangan. Imzolashdan oldin ombor ro'yxati bilan solishtiring.", "This is a draft: numbers were computed from your input. Check against the warehouse records before signing.");
  if (input.notes) notes.push(input.notes);

  return {
    docType,
    title: TITLES[docType],
    number: input.docNumber ?? null,
    date,
    header,
    lines,
    totals,
    statements,
    footer,
    notes,
    input,
    generatedBy: "rules",
  };
}

function transportWord(terms: LcTerms): string | null {
  switch (terms.transportMode) {
    case "road": return "BY ROAD";
    case "sea": return "BY SEA";
    case "air": return "BY AIR";
    case "rail": return "BY RAIL";
    case "multimodal": return "MULTIMODAL";
    default: return null;
  }
}

export async function buildDraft(opts: { docType: DraftDocType; terms: LcTerms; input: DraftInput; lang: Lang }): Promise<DraftCore> {
  const draft = buildDraftTemplate(opts.docType, opts.terms, opts.input, opts.lang);
  if (!aiEnabled()) return draft;
  const langName = { ru: "Russian", uz: "Uzbek (Latin script)", en: "English" }[opts.lang];
  const lcWording = {
    goods: opts.terms.goodsDescription,
    requiredDocuments: opts.terms.requiredDocuments.map((d) => d.description),
    additionalConditions: opts.terms.additionalConditions.map((c) => c.text),
    latestShipmentDate: fmtDateRu(opts.terms.latestShipmentDate),
    expiryDate: fmtDateRu(opts.terms.expiryDate),
  };
  const r = await aiParse({
    schema: DraftNotesSchema,
    system: [
      "You review a draft trade document assembled by code against the wording of a documentary credit.",
      `Write up to 4 short notes in ${langName} for the exporter: what in the LC wording this document must still satisfy or what to double-check (signatures, number of originals, references, wording that must match the LC exactly).`,
      "Do NOT restate notes that already exist. Do NOT propose different numbers, amounts or dates and do not recalculate anything. Do not invent requirements absent from the LC.",
      "Write dates as DD.MM.YYYY, exactly as given.",
      "",
      UNTRUSTED_DATA_RULES,
    ].join("\n"),
    content: `<terms>\n${JSON.stringify(lcWording)}\n</terms>\n<document>\n${JSON.stringify({ title: draft.title, header: draft.header, statements: draft.statements, notes: draft.notes })}\n</document>`,
    effort: "medium",
    lang: opts.lang,
    maxTokens: 4000,
  });
  if (!r.data || !r.data.notes.length) return draft;
  const notes = r.data.notes.slice(0, 4).map((s) => isoDatesToDmy(s.trim())).filter(Boolean);
  return { ...draft, notes: [...draft.notes, ...notes], generatedBy: "ai" };
}

/* ───────────────────────── draft → facts (for engine pre-check / attach) ───────────────────────── */

const DRAFT_TO_DOC: Record<DraftDocType, DocType> = {
  INVOICE: "INVOICE",
  PACKING_LIST: "PACKING_LIST",
  CERT_ORIGIN_APPLICATION: "CERT_ORIGIN",
  CMR_INSTRUCTIONS: "CMR",
  COVER_LETTER: "OTHER",
};

export function draftToFacts(
  draft: Pick<DraftDocument, "docType" | "number" | "date" | "header" | "lines" | "totals" | "input">,
  terms: LcTerms,
): { docType: DocType; label: string; facts: ExtractedFact[] } {
  const docType = DRAFT_TO_DOC[draft.docType];
  const facts: ExtractedFact[] = [];
  const hv = (label: string) => draft.header.find((h) => h.label === label)?.value ?? null;
  const push = (field: FieldKey, value: string | number | boolean | null, opts: { raw?: string | null; unit?: string | null; itemKey?: string | null; quote?: string | null } = {}) => {
    if (value === null || value === undefined || value === "") return;
    const raw = opts.raw ?? String(value);
    const f = makeFact({ field, itemKey: opts.itemKey ?? null, rawText: raw, value, unit: opts.unit ?? null, page: 1, quote: opts.quote ?? raw, confidence: 1, status: "confirmed" }, "generated");
    facts.push(f);
  };
  const party = (label: string, nameField: FieldKey, addrField: FieldKey | null) => {
    const v = hv(label);
    if (!v) return;
    const [name, ...rest] = v.split("\n");
    push(nameField, name.trim(), { quote: `${label}: ${name.trim()}` });
    if (addrField && rest.length) push(addrField, rest.join(", ").trim(), { quote: `${label}: ${rest.join(", ").trim()}` });
  };

  push("doc_number", draft.number);
  push("doc_date", isIsoDate(draft.date) ? draft.date : null);
  const lcRef = hv(DRAFT_LABELS.lcNo);
  const invRef = hv(DRAFT_LABELS.invoiceNo);
  const currency = terms.currency;
  const unit = (terms.quantityUnit ?? "PCS").toUpperCase();
  const sumLines = (k: keyof DraftLine) =>
    draft.lines.length && draft.lines.every((l) => typeof l[k] === "number")
      ? draft.lines.reduce((s, l) => s.plus(l[k] as number), new Decimal(0)).toNumber()
      : null;

  switch (draft.docType) {
    case "INVOICE": {
      party(DRAFT_LABELS.seller, "seller_name", "seller_address");
      party(DRAFT_LABELS.buyer, "buyer_name", "buyer_address");
      push("lc_number_ref", lcRef);
      push("goods_description", draft.lines[0]?.description ?? null);
      push("currency", currency);
      push("incoterms", hv(DRAFT_LABELS.incoterms));
      push("origin_country", hv(DRAFT_LABELS.origin));
      const unitPrices = Array.from(new Set(draft.lines.map((l) => l.unitPrice).filter((x): x is number => x != null)));
      if (unitPrices.length === 1) push("unit_price", unitPrices[0], { unit: currency, raw: `${currency ?? ""} ${fmtMoney(unitPrices[0])}`.trim() });
      const q = sumLines("quantity");
      if (q != null) {
        push("total_quantity", q, { unit, raw: `${fmtInt(q)} ${unit}` });
        push("quantity_unit", unit);
      }
      const a = sumLines("amount");
      if (a != null) push("total_amount", new Decimal(a).toDecimalPlaces(2).toNumber(), { unit: currency, raw: `${currency ?? ""} ${fmtMoney(a)}`.trim() });
      draft.lines.forEach((l, i) => {
        const k = String(i + 1);
        push("item.description", l.description, { itemKey: k });
        if (l.quantity != null) push("item.quantity", l.quantity, { itemKey: k, unit: l.unit, raw: `${fmtInt(l.quantity)} ${l.unit ?? ""}`.trim() });
        if (l.unit) push("item.unit", l.unit, { itemKey: k });
        if (l.unitPrice != null) push("item.unit_price", l.unitPrice, { itemKey: k, unit: currency, raw: fmtMoney(l.unitPrice) });
        if (l.amount != null) push("item.amount", l.amount, { itemKey: k, unit: currency, raw: fmtMoney(l.amount) });
      });
      break;
    }
    case "PACKING_LIST": {
      party(DRAFT_LABELS.seller, "seller_name", "seller_address");
      party(DRAFT_LABELS.buyer, "buyer_name", "buyer_address");
      push("invoice_number_ref", invRef);
      push("lc_number_ref", lcRef);
      push("goods_description", hv(DRAFT_LABELS.goods) ?? draft.lines[0]?.description ?? null);
      const cartons = sumLines("cartons");
      if (cartons != null) {
        push("total_packages", cartons, { unit: "CTN", raw: `${fmtInt(cartons)} CTN` });
        push("package_unit", "CTN");
      }
      const q = sumLines("quantity");
      if (q != null) {
        push("total_quantity", q, { unit, raw: `${fmtInt(q)} ${unit}` });
        push("quantity_unit", unit);
      }
      const net = draft.input.netWeightKg ?? sumLines("netWeightKg");
      const gross = draft.input.grossWeightKg ?? sumLines("grossWeightKg");
      if (net != null) push("net_weight", net, { unit: "kg", raw: `${fmtMoney(net)} KG` });
      if (gross != null) push("gross_weight", gross, { unit: "kg", raw: `${fmtMoney(gross)} KG` });
      draft.lines.forEach((l, i) => {
        const k = String(i + 1);
        push("item.description", l.description, { itemKey: k });
        if (l.cartons != null) push("item.cartons", l.cartons, { itemKey: k, unit: "CTN", raw: `${fmtInt(l.cartons)} CTN` });
        if (l.pcsPerCarton != null) push("item.pcs_per_carton", l.pcsPerCarton, { itemKey: k, unit: "PCS/CTN", raw: `${l.pcsPerCarton} ${unit} / CTN` });
        if (l.quantity != null) push("item.quantity", l.quantity, { itemKey: k, unit, raw: `${fmtInt(l.quantity)} ${unit}` });
        if (l.netWeightKg != null) push("item.net_weight", l.netWeightKg, { itemKey: k, unit: "kg", raw: `${fmtMoney(l.netWeightKg)} KG` });
        if (l.grossWeightKg != null) push("item.gross_weight", l.grossWeightKg, { itemKey: k, unit: "kg", raw: `${fmtMoney(l.grossWeightKg)} KG` });
      });
      break;
    }
    case "CERT_ORIGIN_APPLICATION": {
      party(DRAFT_LABELS.seller, "seller_name", "seller_address");
      party(DRAFT_LABELS.consignee, "consignee_name", null);
      push("origin_country", hv(DRAFT_LABELS.origin));
      push("invoice_number_ref", invRef);
      push("lc_number_ref", lcRef);
      push("issuer_name", hv(DRAFT_LABELS.issuer));
      push("goods_description", draft.lines[0]?.description ?? null);
      const cartons = sumLines("cartons");
      if (cartons != null) {
        push("total_packages", cartons, { unit: "CTN", raw: `${fmtInt(cartons)} CTN` });
        push("package_unit", "CTN");
      }
      const gross = draft.input.grossWeightKg ?? sumLines("grossWeightKg");
      if (gross != null) push("gross_weight", gross, { unit: "kg", raw: `${fmtMoney(gross)} KG` });
      break;
    }
    case "CMR_INSTRUCTIONS": {
      party(DRAFT_LABELS.sender, "seller_name", "seller_address");
      party(DRAFT_LABELS.consignee, "consignee_name", null);
      push("place_of_receipt", hv(DRAFT_LABELS.dispatch));
      push("place_of_delivery", hv(DRAFT_LABELS.destination));
      push("shipment_date", isIsoDate(draft.input.shipmentDate) ? draft.input.shipmentDate : null, { raw: draft.input.shipmentDate ? fmtDocDate(draft.input.shipmentDate) : null });
      push("goods_description", draft.lines[0]?.description ?? null);
      push("carrier_name", hv(DRAFT_LABELS.carrier));
      push("vehicle_number", hv(DRAFT_LABELS.vehicle));
      push("invoice_number_ref", draft.input.invoiceNumber ?? null);
      const cartons = sumLines("cartons");
      if (cartons != null) {
        push("total_packages", cartons, { unit: "CTN", raw: `${fmtInt(cartons)} CTN` });
        push("package_unit", "CTN");
      }
      const gross = draft.input.grossWeightKg ?? sumLines("grossWeightKg");
      if (gross != null) push("gross_weight", gross, { unit: "kg", raw: `${fmtMoney(gross)} KG` });
      break;
    }
    case "COVER_LETTER": {
      push("lc_number_ref", lcRef);
      push("invoice_number_ref", invRef);
      party(DRAFT_LABELS.seller, "seller_name", "seller_address");
      const amt = hv(DRAFT_LABELS.amountDrawn);
      if (amt) {
        const v = new Decimal(amt.replace(/[^\d.]/g, "") || "0").toNumber();
        push("total_amount", v, { unit: readCurrency(amt) ?? currency, raw: amt });
        // Rule 06 checks the currency of every document with a money fact — without it an attached
        // cover letter turned the whole report into "needs review".
        push("currency", readCurrency(amt) ?? currency, { quote: amt });
      }
      break;
    }
  }

  const base = { INVOICE: "INV", PACKING_LIST: "PL", CERT_ORIGIN_APPLICATION: "CO-APP", CMR_INSTRUCTIONS: "CMR-INSTR", COVER_LETTER: "COVER" }[draft.docType];
  const label = draft.number?.trim() || `${base}-DRAFT`;
  return { docType, label, facts };
}
