/** Rules 16 (authentication), 17 (origin), 18 (corrections & versions). */
import type { FieldKey, Finding } from "../../types";
import { normalizeCountry, tokens } from "../normalize";
import {
  type Ctx, type DocInput, type Sub, allRefs, docLabel, docsOf, factRef, fieldReview, findFact, joinTexts, lcRef, mk, readBool, readText, requiredDocsOf, worst,
} from "../context";
import { docTypeName, fieldName, pick, T } from "../messages";

/* ───────────── 16 ───────────── */

export function rule16(ctx: Ctx): Finding[] {
  const { lang } = ctx;
  const out: Finding[] = [];
  for (const d of ctx.docs) {
    const rd = requiredDocsOf(ctx, d.docType)[0] ?? null;
    const needs: Array<{ field: FieldKey; why: string }> = [];
    if (rd?.mustBeSigned) needs.push({ field: "signed", why: rd.quote ?? rd.description });
    if (d.docType === "CMR") {
      needs.push({ field: "carrier_mark_present", why: pick(lang, { ru: "CMR должна иметь подпись/штамп перевозчика (ст. 19 UCP 600)", uz: "CMR da tashuvchining imzosi/muhri bo'lishi kerak (UCP 600 19-modda)", en: "The CMR must bear the carrier's signature/stamp (UCP 600 art. 19)" }) });
      if (findFact(d, "signed") && !needs.some((n) => n.field === "signed")) needs.push({ field: "signed", why: "CMR" });
    }
    if (d.docType === "CERT_ORIGIN") {
      if (!needs.some((n) => n.field === "signed")) needs.push({ field: "signed", why: pick(lang, { ru: "сертификат подписывает составитель", uz: "sertifikatni tuzuvchi imzolaydi", en: "the certificate is signed by its issuer" }) });
      if (findFact(d, "stamp_present")) needs.push({ field: "stamp_present", why: pick(lang, { ru: "печать составителя", uz: "tuzuvchi muhri", en: "issuer's stamp" }) });
    }
    if (!needs.length) continue;
    const subs: Sub[] = [];
    let unreadable = false;
    for (const n of needs) {
      const r = readBool(d, n.field);
      if (!r.ok) {
        unreadable = true;
        subs.push({ status: "needs_review", text: T.needsFieldCheck(lang, n.field, docLabel(d)), refs: [factRef(d, r.fact, n.field)], details: { field: n.field, reason: r.reason } });
      } else if (!r.value) {
        subs.push({
          status: "discrepancy",
          text: pick(lang, { ru: `${docLabel(d)}: нет — ${fieldName(n.field, lang)} (${n.why}).`, uz: `${docLabel(d)}: yo'q — ${fieldName(n.field, lang)} (${n.why}).`, en: `${docLabel(d)}: missing ${fieldName(n.field, lang)} (${n.why}).` }),
          refs: [factRef(d, r.fact)],
          details: { field: n.field, expected: true, actual: false },
        });
      } else {
        subs.push({
          status: "ok",
          text: pick(lang, { ru: `${fieldName(n.field, lang)} — есть.`, uz: `${fieldName(n.field, lang)} — bor.`, en: `${fieldName(n.field, lang)} — present.` }),
          refs: [factRef(d, r.fact)],
        });
      }
    }
    if (unreadable) ctx.unreadable = true;
    const status = worst(subs);
    out.push(
      mk("16", `${d.docType}:${d.documentKey}`, {
        status,
        severity: status === "discrepancy" ? "major" : status === "needs_review" ? "minor" : "info",
        title:
          status === "ok"
            ? pick(lang, { ru: `${d.label}: подпись и отметки есть`, uz: `${d.label}: imzo va belgilar bor`, en: `${d.label}: signature and marks present` })
            : status === "discrepancy"
              ? pick(lang, { ru: `${d.label}: нет требуемого заверения`, uz: `${d.label}: talab qilingan tasdiq yo'q`, en: `${d.label}: required authentication missing` })
              : pick(lang, { ru: `${d.label}: проверьте заверение`, uz: `${d.label}: tasdiqni tekshiring`, en: `${d.label}: check authentication` }),
        message:
          (status === "ok" ? `${docLabel(d)}: ` : "") +
          joinTexts(subs) +
          " " +
          pick(lang, {
            ru: "Наличие рисунка подписи не подтверждает полномочия подписанта.",
            uz: "Imzo tasvirining mavjudligi imzolovchining vakolatini tasdiqlamaydi.",
            en: "A signature image does not prove the signatory's authority.",
          }),
        action:
          status === "ok"
            ? null
            : pick(lang, {
                ru: "Получите документ с подписью/печатью у составителя (для CMR — у перевозчика); нечёткий штамп отправьте на просмотр.",
                uz: "Hujjatni tuzuvchidan (CMR uchun — tashuvchidan) imzo/muhr bilan oling; noaniq muhrni ko'rib chiqishga yuboring.",
                en: "Obtain the signed/stamped document from the issuer (the carrier for a CMR); send an unclear stamp for review.",
              }),
        responsible: status === "ok" ? null : d.docType === "CMR" ? "logistics" : "issuer",
        requirementQuote: rd?.quote ?? rd?.description ?? null,
        details: { checks: subs.map((s) => s.details ?? null).filter(Boolean) },
        refs: allRefs(subs),
        affected: status === "discrepancy" ? [d.versionId] : [],
      }),
    );
  }
  ctx.manualChecks.push(
    pick(lang, {
      ru: "Подписи, печати и число оригиналов проверьте по бумажным оригиналам — сервис видит только скан.",
      uz: "Imzolar, muhrlar va asl nusxalar sonini qog'oz asl nusxalar bo'yicha tekshiring — xizmat faqat skanerni ko'radi.",
      en: "Verify signatures, stamps and the number of originals on the paper originals — the service only sees a scan.",
    }),
    pick(lang, {
      ru: "Проверьте оригиналы и отметки перевозчика в CMR.",
      uz: "Asl nusxalarni va CMR dagi tashuvchi belgilarini tekshiring.",
      en: "Check the originals and the carrier's marks on the CMR.",
    }),
  );
  if (!out.length) {
    out.push(mk("16", "auth", { status: "not_applicable", title: pick(lang, { ru: "Нет требований к заверению", uz: "Tasdiqlash talablari yo'q", en: "No authentication requirements" }), message: T.noDocs(lang, "signed / CMR"), details: { reason: "no_auth_requirements" } }));
  }
  return out;
}

/* ───────────── 17 ───────────── */

function expectedOrigin(ctx: Ctx): { country: string; source: string; quote: string | null } | null {
  const t = ctx.terms!;
  const texts = [t.goodsDescription ?? "", ...t.additionalConditions.map((c) => c.text)];
  for (const s of texts) {
    const m =
      /(?:country of origin|origin|страна происхождения|происхождение)\s*:\s*([A-Za-zА-Яа-яЁё' ]{3,40})/i.exec(s) ??
      /\bof\s+([A-Za-z]+)\s+origin\b/i.exec(s);
    if (m) {
      const c = m[1].trim().replace(/\s+(only|goods|and).*$/i, "");
      if (c && !/^(goods|the)$/i.test(c)) return { country: c, source: "lc", quote: s };
    }
  }
  if (t.beneficiary.country) return { country: t.beneficiary.country, source: "beneficiary", quote: null };
  const addr = t.beneficiary.address;
  if (addr) {
    const last = addr.split(",").pop()?.trim();
    if (last) return { country: last, source: "beneficiary", quote: addr };
  }
  return null;
}

const ISSUER_ALIASES: Array<[RegExp, string]> = [
  [/\bcci\b/g, "chamber commerce industry"],
  [/\bтпп\b/g, "chamber commerce industry"],
  [/торгово[-\s]?промышленн\w*\s+палат\w*/g, "chamber commerce industry"],
  [/savdo[-\s]?sanoat\s+palatasi/g, "chamber commerce industry"],
  [/\bузбекистан\w*|o['’`]?zbekiston\w*|uzbekiston\w*/g, "uzbekistan"],
  [/\brepublic\b/g, ""],
];

export function issuerKey(s: string): Set<string> {
  let x = s.toLowerCase();
  for (const [re, rep] of ISSUER_ALIASES) x = x.replace(re, rep);
  return new Set(tokens(x).filter((t) => !["of", "the", "and", "&", "и", "va"].includes(t)));
}

export function issuerMatches(required: string, actual: string): boolean {
  const a = issuerKey(required);
  const b = issuerKey(actual);
  if (!a.size || !b.size) return false;
  const aInB = [...a].every((t) => b.has(t));
  const bInA = [...b].every((t) => a.has(t));
  return aInB || bInA;
}

export function rule17(ctx: Ctx): Finding[] {
  const { lang } = ctx;
  const cos = docsOf(ctx, "CERT_ORIGIN");
  const rd = requiredDocsOf(ctx, "CERT_ORIGIN")[0] ?? null;
  if (!cos.length) {
    return [
      mk("17", "CERT_ORIGIN", {
        status: "not_applicable",
        title: pick(lang, { ru: "Сертификата происхождения нет", uz: "Kelib chiqish sertifikati yo'q", en: "No certificate of origin" }),
        message: rd
          ? pick(lang, { ru: `Сертификат не загружен (${T.seeRule(lang, "02")}).`, uz: `Sertifikat yuklanmagan (${T.seeRule(lang, "02")}).`, en: `Certificate not uploaded (${T.seeRule(lang, "02")}).` })
          : pick(lang, {
              ru: `Проверка исключена: ${ctx.lcVersionLabel} не требует сертификат происхождения.`,
              uz: `Tekshiruv chiqarildi: ${ctx.lcVersionLabel} kelib chiqish sertifikatini talab qilmaydi.`,
              en: `Check excluded: ${ctx.lcVersionLabel} does not call for a certificate of origin.`,
            }),
        details: { reason: rd ? "missing_certificate" : `not_required_by:${ctx.lcVersionLabel}`, lcVersion: ctx.lcVersionLabel },
      }),
    ];
  }
  const exp = expectedOrigin(ctx);
  const out: Finding[] = [];
  for (const d of cos) {
    const scope = `CERT_ORIGIN:${d.documentKey}`;
    const subs: Sub[] = [];
    const o = readText(d, "origin_country");
    if (!o.ok) {
      out.push(fieldReview(ctx, "17", scope, d, o, "origin_country", { responsible: "issuer" }));
      continue;
    }
    if (!exp) {
      subs.push({
        status: "needs_review",
        text: pick(lang, {
          ru: `Страна происхождения «${o.value}»; в LC ожидаемая страна не указана — проверьте вручную.`,
          uz: `Kelib chiqish mamlakati «${o.value}»; LC da kutilgan mamlakat ko'rsatilmagan — qo'lda tekshiring.`,
          en: `Origin "${o.value}"; the LC states no expected country — check manually.`,
        }),
        refs: [factRef(d, o.fact)],
      });
    } else {
      const ok = normalizeCountry(o.value) === normalizeCountry(exp.country);
      subs.push({
        status: ok ? "ok" : "discrepancy",
        text: pick(lang, {
          ru: `Страна происхождения «${o.value}», ожидается «${exp.country}»${exp.source === "beneficiary" ? " (страна бенефициара)" : " (по LC)"}${ok ? " — совпадает." : " — не совпадает."}`,
          uz: `Kelib chiqish mamlakati «${o.value}», kutilgan «${exp.country}»${exp.source === "beneficiary" ? " (benefitsiar mamlakati)" : " (LC bo'yicha)"}${ok ? " — mos." : " — mos emas."}`,
          en: `Origin "${o.value}", expected "${exp.country}"${exp.source === "beneficiary" ? " (beneficiary's country)" : " (per LC)"}${ok ? " — matches." : " — does not match."}`,
        }),
        refs: [factRef(d, o.fact), lcRef(ctx, exp.source === "lc" ? "goodsDescription" : "beneficiary", exp.country, exp.quote)],
        details: { field: "origin_country", expected: exp.country, actual: o.value },
      });
    }
    if (rd?.issuer) {
      const i = readText(d, "issuer_name");
      if (!i.ok) {
        ctx.unreadable = true;
        subs.push({ status: "needs_review", text: T.needsFieldCheck(lang, "issuer_name", docLabel(d)), refs: [factRef(d, i.fact, "issuer_name")], details: { reason: i.reason } });
      } else {
        const ok = issuerMatches(rd.issuer, i.value);
        subs.push({
          status: ok ? "ok" : "discrepancy",
          text: pick(lang, {
            ru: `Выдан: «${i.value}», LC требует: «${rd.issuer}»${ok ? " — совпадает." : " — другой составитель."}`,
            uz: `Bergan: «${i.value}», LC talab qiladi: «${rd.issuer}»${ok ? " — mos." : " — boshqa tuzuvchi."}`,
            en: `Issued by "${i.value}", the LC requires "${rd.issuer}"${ok ? " — matches." : " — different issuer."}`,
          }),
          refs: [factRef(d, i.fact), lcRef(ctx, "requiredDocuments", rd.issuer, rd.quote ?? rd.description)],
          details: { field: "issuer_name", expected: rd.issuer, actual: i.value },
        });
      }
    }
    const status = worst(subs);
    const bad = subs.find((s) => s.status === "discrepancy");
    out.push(
      mk("17", scope, {
        status,
        severity: status === "discrepancy" ? "major" : status === "needs_review" ? "minor" : "info",
        title:
          status === "ok"
            ? pick(lang, { ru: "Происхождение и составитель совпадают", uz: "Kelib chiqish va tuzuvchi mos", en: "Origin and issuer match" })
            : status === "discrepancy"
              ? pick(lang, { ru: "Сертификат не соответствует LC", uz: "Sertifikat LC ga mos emas", en: "Certificate does not comply with the LC" })
              : pick(lang, { ru: "Проверьте сертификат", uz: "Sertifikatni tekshiring", en: "Check the certificate" }),
        message:
          joinTexts(subs) +
          " " +
          pick(lang, {
            ru: "Страна отправления не всегда страна происхождения — одно поле не заполняется из другого.",
            uz: "Jo'natish mamlakati har doim ham kelib chiqish mamlakati emas — bir maydon boshqasidan to'ldirilmaydi.",
            en: "The country of dispatch is not necessarily the country of origin — one is never filled from the other.",
          }),
        action:
          status === "ok"
            ? null
            : pick(lang, {
                ru: "Обратитесь к составителю сертификата (ТПП Узбекистана) за исправленным документом.",
                uz: "Tuzatilgan hujjat uchun sertifikat tuzuvchisiga (O'zbekiston SSP) murojaat qiling.",
                en: "Ask the certificate issuer (CCI of Uzbekistan) for a corrected document.",
              }),
        responsible: status === "ok" ? null : "issuer",
        requirementQuote: rd?.quote ?? rd?.description ?? null,
        details: bad?.details ?? {},
        refs: allRefs(subs),
        affected: status === "discrepancy" ? [d.versionId] : [],
      }),
    );
  }
  return out;
}

/* ───────────── 18 ───────────── */

export function rule18(ctx: Ctx): Finding[] {
  const { lang } = ctx;
  const out: Finding[] = [];
  for (const d of ctx.docs) {
    const scope = `${d.docType}:${d.documentKey}`;
    if (findFact(d, "corrections_present")) {
      const c = readBool(d, "corrections_present");
      if (!c.ok) out.push(fieldReview(ctx, "18", scope, d, c, "corrections_present", { responsible: "issuer" }));
      else if (c.value) {
        const a = readBool(d, "corrections_authenticated");
        if (a.ok && a.value) {
          out.push(
            mk("18", scope, {
              status: "ok",
              title: pick(lang, { ru: "Исправления заверены", uz: "Tuzatishlar tasdiqlangan", en: "Corrections authenticated" }),
              message: pick(lang, { ru: `${docLabel(d)}: видимые исправления заверены составителем.`, uz: `${docLabel(d)}: ko'rinadigan tuzatishlar tuzuvchi tomonidan tasdiqlangan.`, en: `${docLabel(d)}: visible corrections are authenticated by the issuer.` }),
              refs: [factRef(d, c.fact), factRef(d, a.fact)],
            }),
          );
        } else {
          out.push(
            mk("18", scope, {
              status: "discrepancy",
              severity: "major",
              title: pick(lang, { ru: `${d.label}: исправления не заверены`, uz: `${d.label}: tuzatishlar tasdiqlanmagan`, en: `${d.label}: corrections not authenticated` }),
              message: pick(lang, {
                ru: `${docLabel(d)} содержит видимые исправления без заверения составителя (ISBP 821).`,
                uz: `${docLabel(d)} tuzuvchi tasdig'isiz ko'rinadigan tuzatishlarni o'z ichiga oladi (ISBP 821).`,
                en: `${docLabel(d)} has visible corrections not authenticated by the issuer (ISBP 821).`,
              }),
              action: pick(lang, {
                ru: "Запросите у составителя исправленный документ или заверение исправлений и повторите связанные проверки.",
                uz: "Tuzuvchidan tuzatilgan hujjat yoki tuzatishlar tasdig'ini so'rang va bog'liq tekshiruvlarni takrorlang.",
                en: "Ask the issuer for a corrected document or authentication of the corrections and re-run related checks.",
              }),
              responsible: "issuer",
              details: { expected: "authenticated", actual: a.ok ? String(a.value) : null },
              refs: [factRef(d, c.fact), ...(a.fact ? [factRef(d, a.fact)] : [])],
              affected: [d.versionId],
            }),
          );
        }
      }
    }
    if (d.version > 1) {
      out.push(
        mk("18", `${scope}:version`, {
          status: "ok",
          title: pick(lang, { ru: `${d.label} заменён v${d.version - 1}→v${d.version}`, uz: `${d.label} almashtirildi v${d.version - 1}→v${d.version}`, en: `${d.label} replaced v${d.version - 1}→v${d.version}` }),
          message: pick(lang, {
            ru: `Проверка выполнена по версии ${d.version}. Предыдущая версия хранится в истории; связанные проверки пересчитаны.`,
            uz: `Tekshiruv ${d.version}-versiya bo'yicha bajarildi. Oldingi versiya tarixda saqlanadi; bog'liq tekshiruvlar qayta hisoblandi.`,
            en: `Checked on version ${d.version}. The previous version is kept in history; related checks were recomputed.`,
          }),
          details: { version: d.version },
          refs: [factRef(d, null)],
        }),
      );
    }
  }
  if (!out.length) {
    out.push(
      mk("18", "set", {
        status: "ok",
        title: pick(lang, { ru: "Исправлений не отмечено", uz: "Tuzatishlar qayd etilmagan", en: "No corrections recorded" }),
        message: pick(lang, {
          ru: "В извлечённых данных нет отметок о видимых исправлениях. Проверьте оригиналы на исправления от руки.",
          uz: "Ajratilgan ma'lumotlarda ko'rinadigan tuzatishlar belgilari yo'q. Asl nusxalarda qo'lda tuzatishlarni tekshiring.",
          en: "Extracted data shows no visible corrections. Check the originals for handwritten corrections.",
        }),
        details: { note: "no_correction_facts" },
      }),
    );
  }
  return out;
}

export function docName(d: DocInput, lang: Parameters<typeof docTypeName>[1]) {
  return `${docTypeName(d.docType, lang)} ${docLabel(d)}`;
}
