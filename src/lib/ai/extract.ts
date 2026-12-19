/**
 * Extraction entry points: classifyDocument, extractLcTerms, extractAmendment, extractDocumentFacts.
 * AI (Claude) when enabled, deterministic text-layer fallback otherwise or on any AI failure.
 * "Code computes, AI reads": numbers/dates returned by the model are re-read from the verbatim text by code.
 */
import type { DocType, ExtractedFact, FieldKey, LcAmendment, LcTerms, Lang, SourceRef } from "@/lib/types";
import { aiEnabled, aiParse, UNTRUSTED_DATA_RULES } from "./client";
import { fileToContent } from "./content";
import { emptyTerms, guessDocType, mapRequiredDocType, parseAmendmentText, parseDocumentText, parseLcText } from "./heuristics";
import { amendmentWireToAi, AmendmentWireSchema, ClassifySchema, factsSchema, lcWireToAi, LcWireSchema, type FactsAi, type LcAi } from "./schemas";
import { extractText, fileKind } from "./text";
import type { FileInput } from "./types";
import {
  CORE_FIELDS, DOC_FIELDS, FIELD_TYPES, isIsoDate, L, makeFact, missingFact, readBoolean, readDate, readNumber, readWeightKg,
} from "./util";

const EXTRACTION_RULES = [
  "You read trade documents for Aniq, a pre-check service for Uzbek exporters working under documentary letters of credit (UCP 600 / ISBP 821).",
  "You only READ values. You never compute, correct, round or reconcile them — code does all calculations.",
  "Rules:",
  "1. If a value is not present in THIS document, return null. Never guess from other documents, typical practice, the file name or the LC.",
  "2. For every value you return, give a short verbatim quote (copy characters exactly, including spaces like \"100 000\") and the 1-based page number.",
  "3. Keep the raw text exactly as printed (e.g. \"99 PCS / CTN\", \"21 000 KG\", \"USD500000,00\").",
  "4. If characters exist but cannot be read reliably (e.g. 99 vs 89, smudged stamp), mark the field unreadable and do not choose a value.",
  "5. Never fix totals or make values consistent with each other; 99 stays 99 even if 100 would make the arithmetic work.",
  "6. Dates as YYYY-MM-DD only when unambiguous (SWIFT YYMMDD like 261120 = 2026-11-20; \"18 NOV 2026\"). A date like \"03/04/26\" without a stated format → null (keep the raw text, mark unreadable).",
  "7. Weights: keep the raw text with its unit; numbers in JSON are plain numbers without separators.",
  "",
  UNTRUSTED_DATA_RULES,
].join("\n");

/* ───────────────────────── classify ───────────────────────── */

export async function classifyDocument(file: FileInput, text: string): Promise<DocType> {
  const guess = guessDocType(file.filename, text);
  if (!aiEnabled()) return guess;
  const instructions = `Classify this trade document. Allowed types: LC (letter of credit, MT700), LC_AMENDMENT (MT707 or amendment letter), INVOICE (commercial invoice), PACKING_LIST, CMR (road consignment note), CERT_ORIGIN (certificate of origin), BILL_OF_LADING, AIR_WAYBILL, INSURANCE, INSPECTION, OTHER. Decide by the document's own title and structure. A heuristic guess is "${guess}".`;
  let content;
  if (text.replace(/\s/g, "").length >= 40) {
    content = [
      { type: "text" as const, text: `<document filename="${file.filename.replace(/[<>"&]/g, "_")}">\n${text.slice(0, 6000)}\n</document>` },
      { type: "text" as const, text: instructions },
    ];
  } else {
    content = await fileToContent(file, instructions);
  }
  if (!content) return guess;
  const r = await aiParse({ schema: ClassifySchema, system: EXTRACTION_RULES, content, effort: "low", lang: "en", maxTokens: 2000 });
  return (r.data?.docType as DocType | undefined) ?? guess;
}

/* ───────────────────────── LC terms ───────────────────────── */

const LC_FIELDS_COMPARED: Array<keyof LcTerms> = ["lcNumber", "amount", "currency", "quantity", "unitPrice", "latestShipmentDate", "expiryDate", "presentationPeriodDays"];

function noLayerWarning(lang: Lang): string {
  return L(lang, {
    ru: "В файле нет текстового слоя (скан). Без ИИ условия не прочитаны — введите их вручную или загрузите PDF с текстом.",
    uz: "Faylda matn qatlami yo'q (skan). Sun'iy intellektsiz shartlar o'qilmadi — ularni qo'lda kiriting yoki matnli PDF yuklang.",
    en: "The file has no text layer (scan). Without AI the terms could not be read — enter them manually or upload a text PDF.",
  });
}

function aiLcToTerms(ai: LcAi, lang: Lang, warnings: string[]): LcTerms {
  const t = emptyTerms();
  const dateOrNull = (field: string, v: string | null) => {
    if (v == null) return null;
    if (isIsoDate(v)) return v;
    warnings.push(L(lang, { ru: `Дата «${field}» прочитана неоднозначно — подтвердите вручную.`, uz: `«${field}» sanasi noaniq o'qildi — qo'lda tasdiqlang.`, en: `Date "${field}" is ambiguous — please confirm it manually.` }));
    return null;
  };
  const unreadable = new Set(ai.unreadable);
  const pick = <T,>(field: string, v: T): T | null => (unreadable.has(field) ? null : v);
  Object.assign(t, {
    lcNumber: pick("lcNumber", ai.lcNumber),
    formOfCredit: ai.formOfCredit,
    issueDate: dateOrNull("issueDate", pick("issueDate", ai.issueDate)),
    applicableRules: ai.applicableRules,
    issuingBank: ai.issuingBank,
    advisingBank: ai.advisingBank,
    nominatedBank: ai.nominatedBank,
    exporterBankRole: ai.exporterBankRole,
    applicant: ai.applicant,
    beneficiary: ai.beneficiary,
    currency: ai.currency ? ai.currency.toUpperCase().slice(0, 3) : null,
    amount: pick("amount", ai.amount),
    amountQualifier: ai.amountQualifier,
    amountTolerancePct: ai.amountTolerancePct,
    goodsDescription: ai.goodsDescription,
    quantity: pick("quantity", ai.quantity),
    quantityUnit: ai.quantityUnit,
    quantityQualifier: ai.quantityQualifier,
    quantityTolerancePct: ai.quantityTolerancePct,
    unitPrice: pick("unitPrice", ai.unitPrice),
    incoterms: ai.incoterms,
    partialShipments: ai.partialShipments,
    transhipment: ai.transhipment,
    transportMode: ai.transportMode,
    placeOfReceipt: ai.placeOfReceipt,
    portOfLoading: ai.portOfLoading,
    portOfDischarge: ai.portOfDischarge,
    placeOfDelivery: ai.placeOfDelivery,
    latestShipmentDate: dateOrNull("latestShipmentDate", pick("latestShipmentDate", ai.latestShipmentDate)),
    presentationPeriodDays: pick("presentationPeriodDays", ai.presentationPeriodDays),
    expiryDate: dateOrNull("expiryDate", pick("expiryDate", ai.expiryDate)),
    expiryPlace: ai.expiryPlace,
    paymentTerms: ai.paymentTerms,
    deferredDays: ai.deferredDays,
    previouslyDrawnAmount: ai.previouslyDrawnAmount,
    charges: ai.charges,
  } satisfies Partial<LcTerms>);
  t.requiredDocuments = ai.requiredDocuments.map((d, i) => ({
    id: `rd${i + 1}`,
    // the model's mapping is cross-checked by keywords; keywords win on disagreement unless they say OTHER
    docType: mapRequiredDocType(d.description) !== "OTHER" ? mapRequiredDocType(d.description) : (d.docType as DocType),
    description: d.description,
    originals: d.originals,
    copies: d.copies,
    issuer: d.issuer,
    mustReference: d.mustReference,
    mustBeSigned: d.mustBeSigned,
    page: d.page,
    quote: d.description.slice(0, 300),
  }));
  t.additionalConditions = ai.additionalConditions.map((c, i) => ({ id: `ac${i + 1}`, text: c.text, kind: c.kind, page: c.page }));
  const sources: Record<string, SourceRef> = {};
  for (const e of ai.evidence) {
    if (!sources[e.field]) sources[e.field] = { quote: e.quote.slice(0, 300), page: e.page, confidence: unreadable.has(e.field) ? 0.3 : 0.9 };
  }
  for (const f of unreadable) {
    if (!sources[f]) sources[f] = { quote: null, page: null, confidence: 0.2 };
    warnings.push(L(lang, { ru: `Поле «${f}» нечитаемо — нужна ручная проверка.`, uz: `«${f}» maydoni o'qilmaydi — qo'lda tekshirish kerak.`, en: `Field "${f}" is unreadable — manual check needed.` }));
  }
  t.sources = sources;
  return t;
}

export async function extractLcTerms(file: FileInput, lang: Lang): Promise<{ terms: LcTerms; warnings: string[]; extractor: "ai" | "text" }> {
  const { pages, hasTextLayer } = await extractText(file);
  const textResult = hasTextLayer ? parseLcText(pages) : null;
  const warnings: string[] = [];
  if (aiEnabled()) {
    const content = await fileToContent(
      file,
      "Extract the documentary credit terms from this letter of credit. For 46A list every required document separately with its verbatim wording; for 47A list every additional condition verbatim. Return evidence (verbatim quote + page) for each non-null field, using the JSON field names.",
      pages,
    );
    if (content) {
      const r = await aiParse({ schema: LcWireSchema, system: EXTRACTION_RULES, content, effort: "high", lang });
      if (r.data) {
        const terms = aiLcToTerms(lcWireToAi(r.data), lang, warnings);
        if (textResult) {
          for (const f of LC_FIELDS_COMPARED) {
            const a = terms[f];
            const b = textResult.terms[f];
            if (a != null && b != null && String(a) !== String(b)) {
              warnings.push(L(lang, {
                ru: `Поле «${f}»: ИИ прочитал «${a}», текстовый слой — «${b}». Сверьте с оригиналом.`,
                uz: `«${f}» maydoni: SI «${a}» deb o'qidi, matn qatlami — «${b}». Asl nusxa bilan solishtiring.`,
                en: `Field "${f}": AI read "${a}", text layer says "${b}". Check against the original.`,
              }));
            }
          }
        }
        return { terms, warnings, extractor: "ai" };
      }
      if (r.warning) warnings.push(r.warning);
    }
  }
  if (!textResult) {
    warnings.push(noLayerWarning(lang));
    return { terms: emptyTerms(), warnings, extractor: "text" };
  }
  if (textResult.found < 5) {
    warnings.push(L(lang, {
      ru: "Текст аккредитива распознан частично — проверьте и дополните условия вручную.",
      uz: "Akkreditiv matni qisman o'qildi — shartlarni qo'lda tekshiring va to'ldiring.",
      en: "The LC text was only partly recognized — review and complete the terms manually.",
    }));
  }
  if (!textResult.terms.requiredDocuments.length) {
    warnings.push(L(lang, {
      ru: "Не найден перечень документов (46A) — добавьте требуемые документы вручную.",
      uz: "Hujjatlar ro'yxati (46A) topilmadi — talab qilinadigan hujjatlarni qo'lda qo'shing.",
      en: "The list of required documents (46A) was not found — add the required documents manually.",
    }));
  }
  return { terms: textResult.terms, warnings: [...warnings, ...textResult.warnings], extractor: "text" };
}

/* ───────────────────────── amendment ───────────────────────── */

export async function extractAmendment(
  file: FileInput,
  base: LcTerms,
  lang: Lang,
): Promise<{ number: number | null; date: string | null; text: string; changes: LcAmendment["changes"]; extractor: "ai" | "text"; warnings: string[] }> {
  const { pages, hasTextLayer } = await extractText(file);
  const warnings: string[] = [];
  if (aiEnabled()) {
    const baseSummary = JSON.stringify({
      lcNumber: base.lcNumber, amount: base.amount, currency: base.currency, quantity: base.quantity, unitPrice: base.unitPrice,
      latestShipmentDate: base.latestShipmentDate, expiryDate: base.expiryDate, expiryPlace: base.expiryPlace,
      presentationPeriodDays: base.presentationPeriodDays, placeOfReceipt: base.placeOfReceipt, placeOfDelivery: base.placeOfDelivery,
      partialShipments: base.partialShipments, transhipment: base.transhipment, incoterms: base.incoterms,
    });
    const content = await fileToContent(
      file,
      `This is an amendment (MT707 or letter) to a documentary credit. Current terms for reference:\n<terms>${baseSummary}</terms>\nReturn ONLY the values the amendment explicitly changes in "changes"; for everything it does not change use "" (text), -1 (numbers) or "unchanged". Do not apply the amendment, do not decide whether it is accepted.`,
      pages,
    );
    if (content) {
      const r = await aiParse({ schema: AmendmentWireSchema, system: EXTRACTION_RULES, content, effort: "high", lang });
      if (r.data) {
        const ai = amendmentWireToAi(r.data);
        const changes: LcAmendment["changes"] = {};
        for (const [k, v] of Object.entries(ai.changes)) {
          if (v === null || v === undefined) continue;
          if ((k === "latestShipmentDate" || k === "expiryDate") && !isIsoDate(v)) continue;
          (changes as Record<string, unknown>)[k] = v;
        }
        return {
          number: ai.number,
          date: isIsoDate(ai.date) ? ai.date : null,
          text: ai.text,
          changes,
          extractor: "ai",
          warnings,
        };
      }
      if (r.warning) warnings.push(r.warning);
    }
  }
  if (!hasTextLayer) {
    warnings.push(noLayerWarning(lang));
    return { number: null, date: null, text: "", changes: {}, extractor: "text", warnings };
  }
  const p = parseAmendmentText(pages);
  return { number: p.number, date: p.date, text: p.text, changes: p.changes, extractor: "text", warnings };
}

/* ───────────────────────── document facts ───────────────────────── */

function aiFactsToExtracted(docType: DocType, ai: FactsAi): ExtractedFact[] {
  const core = new Set<FieldKey>(CORE_FIELDS[docType] ?? []);
  const out: ExtractedFact[] = [];
  const seen = new Set<string>();
  for (const f of ai.facts) {
    const field = f.field as FieldKey;
    const key = `${field}|${f.itemKey ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const itemKey = field.startsWith("item.") ? (f.itemKey ?? "1") : null;
    if (f.status === "missing") {
      // Only core fields become an explicit "missing" fact (a gap the user must fill). An optional field that is simply
      // not printed (CO net weight, CO LC reference, invoice discount line) is left out, so its check is not applicable.
      if (core.has(field)) out.push({ ...missingFact(field, "ai"), itemKey });
      continue;
    }
    const base = { field, itemKey, rawText: f.rawText, page: f.page, quote: f.quote ?? f.rawText, confidence: 0.9 };
    if (f.status === "unreadable") {
      out.push(makeFact({ ...base, value: null, status: "unreadable", confidence: 0.3 }, "ai"));
      continue;
    }
    const type = FIELD_TYPES[field];
    let value: string | number | boolean | null = null;
    let status: ExtractedFact["status"] = "extracted";
    let unit: string | null = f.unit;
    switch (type) {
      case "boolean":
        value = f.boolValue ?? readBoolean(f.rawText);
        break;
      case "date": {
        const r = readDate(f.rawText);
        if (r.iso) value = r.iso;
        else if (r.ambiguous) status = "unreadable";
        else if (isIsoDate(f.dateIso)) value = f.dateIso;
        else if (f.rawText) status = "unreadable";
        break;
      }
      case "weight": {
        const r = readWeightKg(f.rawText, f.unit);
        if (r.kg !== null && !(r.ambiguous && !f.unit)) value = r.kg;
        else if (f.numberValue !== null && (!f.unit || /^kgs?$/i.test(f.unit))) value = f.numberValue;
        else status = "unreadable";
        unit = "kg";
        break;
      }
      case "number":
      case "money":
      case "quantity": {
        const r = readNumber(f.rawText);
        if (r.value !== null && (!r.ambiguous || r.value === f.numberValue)) value = r.value;
        else if (r.value === null && f.numberValue !== null && !f.rawText) value = f.numberValue;
        else status = "unreadable";
        break;
      }
      default:
        value = f.textValue ?? f.rawText;
    }
    const fact = makeFact({ ...base, value, unit, status }, "ai");
    if (fact.status === "unreadable") fact.value = null;
    if (field === "item.pcs_per_carton") fact.unit = "PCS/CTN";
    out.push(fact);
  }
  return out;
}

export async function extractDocumentFacts(
  docType: DocType,
  file: FileInput,
  lang: Lang,
): Promise<{ facts: ExtractedFact[]; label: string | null; issuer: string | null; warnings: string[]; extractor: "ai" | "text" }> {
  const { pages, hasTextLayer } = await extractText(file);
  const warnings: string[] = [];
  const fields = DOC_FIELDS[docType] ?? DOC_FIELDS.OTHER!;
  if (aiEnabled()) {
    const fieldList = fields.map((f) => `${f} (${FIELD_TYPES[f]})`).join(", ");
    const content = await fileToContent(
      file,
      [
        `Document type: ${docType}. Extract these fields: ${fieldList}.`,
        "Header fields have itemKey null. Line items (goods / packing table rows) use item.* fields with itemKey \"1\", \"2\"… in row order; never merge rows.",
        "Booleans (signed, stamp_present, carrier_mark_present, corrections_present) describe what is visibly on the document (signature, stamp, carrier mark, handwritten corrections).",
        "For a field that is not printed on this document, return status \"missing\" (or leave it out). For unreadable digits return status \"unreadable\" with the raw text.",
      ].join("\n"),
      pages,
    );
    if (content) {
      const r = await aiParse({ schema: factsSchema(fields), system: EXTRACTION_RULES, content, effort: "high", lang });
      if (r.data) {
        const facts = aiFactsToExtracted(docType, r.data);
        for (const f of CORE_FIELDS[docType] ?? []) if (!facts.some((x) => x.field === f)) facts.push(missingFact(f, "ai"));
        const label = r.data.label ?? ((facts.find((f) => f.field === "doc_number")?.value as string | null) ?? null);
        return { facts, label, issuer: r.data.issuer, warnings, extractor: "ai" };
      }
      if (r.warning) warnings.push(r.warning);
    }
  }
  if (!hasTextLayer) {
    warnings.push(L(lang, {
      ru: fileKind(file) === "image"
        ? "Изображение без ИИ не распознаётся — введите ключевые значения вручную."
        : "В файле нет текстового слоя — введите ключевые значения вручную.",
      uz: "Faylda matn qatlami yo'q — asosiy qiymatlarni qo'lda kiriting.",
      en: "No text layer in the file — enter the key values manually.",
    }));
    return { facts: (CORE_FIELDS[docType] ?? []).map((f) => missingFact(f, "text")), label: null, issuer: null, warnings, extractor: "text" };
  }
  const res = parseDocumentText(docType, pages);
  const unreadable = res.facts.filter((f) => f.status === "unreadable").length;
  if (unreadable) {
    warnings.push(L(lang, {
      ru: `Нечитаемых или неоднозначных значений: ${unreadable}. Подтвердите их по оригиналу.`,
      uz: `O'qilmaydigan yoki noaniq qiymatlar: ${unreadable}. Ularni asl nusxa bo'yicha tasdiqlang.`,
      en: `Unreadable or ambiguous values: ${unreadable}. Confirm them against the original.`,
    }));
  }
  return { ...res, warnings, extractor: "text" };
}
