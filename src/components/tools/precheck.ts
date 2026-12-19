/**
 * Builder preview: turns the engine pre-check lines of a draft ("<title>: <message>", in the deal's report language)
 * into short user wording and splits them into «в этом документе» / «в других документах сделки».
 * Pure (no React) — tested in tools.test.ts. Never changes a number: only wording and grouping.
 */
import type { DealDetail, DraftDocument } from "@/lib/types";

export interface PrecheckItem {
  text: string;
  tone: "bad" | "warn";
}
export interface PrecheckView {
  own: PrecheckItem[];
  other: PrecheckItem[];
}

type T = (key: string, vars?: Record<string, string | number>) => string;

/** Engine «field needs review» sentence in ru / uz / en: groups → [docLabel, field]. */
const NEEDS_FIELD: Array<{ re: RegExp; doc: number; field: number }> = [
  { re: /Нужна сверка поля «([^»]+)» в (.+?): значение не прочитано надёжно или отсутствует\.(?:\s*Окончательный вывод не делается до подтверждения\.)?/, doc: 2, field: 1 },
  { re: /(\S+(?: v\d+)?) hujjatidagi «([^»]+)» maydonini tekshirish kerak: qiymat ishonchli o'qilmadi yoki yo'q\.(?:\s*Tasdiqlanmaguncha yakuniy xulosa chiqarilmaydi\.)?/, doc: 1, field: 2 },
  { re: /Field "([^"]+)" in (.+?) needs review: the value is unreadable or missing\.(?:\s*No final conclusion until it is confirmed\.)?/, doc: 2, field: 1 },
];

/** Engine explanations that mean nothing to a person filling in a form. */
const NOISE = [
  /\s*Ведущие нули и символы сравниваются точно\./g,
  /\s*Boshlang'ich nollar va belgilar aniq solishtiriladi\./g,
  /\s*Leading zeros and characters are compared exactly\./g,
  /\s*Наличие рисунка подписи не подтверждает полномочия подписанта\./g,
  /\s*Imzo tasvirining mavjudligi imzolovchining vakolatini tasdiqlamaydi\./g,
  /\s*A signature image does not prove the signatory's authority\./g,
  /\s*Окончательный вывод не делается до подтверждения\./g,
  /\s*Tasdiqlanmaguncha yakuniy xulosa chiqarilmaydi\./g,
  /\s*No final conclusion until it is confirmed\./g,
];

/** Lines about a packing list's own rows (rule 10) — they belong to the packing list, not to other drafts. */
const PACKING_INTERNAL = /По строкам|Qatorlar bo'yicha|By lines|By rows|Per lines/i;
const SIGNATURE_FIELD = /подпис|печат|signature|stamp|imzo|muhr/i;
const BAD = /расхожд|discrep|nomuvofiq|разниц|differ|farq|вместо|instead of|o'rniga/i;

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** "PL-01 v1" → "PL-01": version numbers are internal. */
const dropVersions = (s: string) => s.replace(/(\S) v\d+\b/g, "$1");

export function precheckView(
  draft: Pick<DraftDocument, "docType" | "number" | "warnings">,
  documents: DealDetail["documents"],
  t: T,
): PrecheckView {
  const ownLabel = draft.number?.trim() || null;
  const isOwn = (label: string) => {
    const l = label.replace(/ v\d+$/, "").trim();
    return /-DRAFT$/.test(l) || (!!ownLabel && l === ownLabel);
  };
  // labels of the other documents of the deal (not the LC: a conflict with the LC is about this draft)
  const others = documents
    .filter((d) => !d.superseded && d.docType !== "LC" && d.docType !== "LC_AMENDMENT" && d.label && d.label !== ownLabel)
    .map((d) => new RegExp(`(^|[\\s«"(])${escapeRe(d.label)}( v\\d+)?(?=$|[\\s,.:;»")])`));

  const own: PrecheckItem[] = [];
  const other: PrecheckItem[] = [];
  const seen = new Set<string>();
  const push = (group: PrecheckItem[], text: string, tone: PrecheckItem["tone"]) => {
    const key = text.trim();
    if (!key || seen.has(key)) return;
    seen.add(key);
    group.push({ text: key, tone });
  };

  for (const raw of draft.warnings) {
    let handled = false;
    for (const nf of NEEDS_FIELD) {
      const m = nf.re.exec(raw);
      if (!m) continue;
      const doc = m[nf.doc];
      const field = m[nf.field];
      if (isOwn(doc)) {
        push(own, SIGNATURE_FIELD.test(field) ? t("tools.pc.sign") : t("tools.pc.missing", { field }), "warn");
      } else {
        push(other, t("tools.pc.otherMissing", { doc: dropVersions(doc), field }), "warn");
      }
      handled = true;
      break;
    }
    if (handled) continue;

    let text = raw;
    for (const re of NOISE) text = text.replace(re, "");
    text = dropVersions(text).replace(/\s{2,}/g, " ").trim();
    const tone: PrecheckItem["tone"] = BAD.test(raw) ? "bad" : "warn";
    const aboutOther = others.some((re) => re.test(raw)) || (draft.docType !== "PACKING_LIST" && PACKING_INTERNAL.test(raw));
    push(aboutOther ? other : own, text, tone);
  }
  return { own, other };
}
