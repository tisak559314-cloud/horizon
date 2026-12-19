/** Rules 10 (packing arithmetic), 11 (net ≤ gross), 12 (consignment across documents). */
import Decimal from "decimal.js";
import type { Finding, FindingRef } from "../../types";
import {
  type Ctx, type Sub, allRefs, docLabel, docsOf, factRef, fieldReview, findFact, hasFact, itemKeys, joinTexts, lcRef, mk, readKg, readNum, worst,
} from "../context";
import { fmtNum, fmtSigned, pick, T } from "../messages";

/* ───────────── 10 ───────────── */

export function rule10(ctx: Ctx): Finding[] {
  const { lang } = ctx;
  const out: Finding[] = [];
  const pls = ctx.docs.filter((d) => d.docType === "PACKING_LIST" || d.facts.some((f) => f.field === "item.cartons"));
  for (const pl of pls) {
    const scope = `${pl.docType}:${pl.documentKey}`;
    const lines = itemKeys(pl).filter((k) => findFact(pl, "item.cartons", k));
    if (!lines.length) {
      out.push(fieldReview(ctx, "10", scope, pl, { ok: false, reason: "absent", fact: null }, "item.cartons", { responsible: "warehouse" }));
      continue;
    }
    let qty = new Decimal(0);
    let ctn = new Decimal(0);
    const lineRefs: FindingRef[] = [];
    const lineTexts: string[] = [];
    let failed: Finding | null = null;
    for (const k of lines) {
      const c = readNum(pl, "item.cartons", k);
      if (!c.ok) { failed = fieldReview(ctx, "10", scope, pl, c, "item.cartons", { responsible: "warehouse" }); break; }
      const p = readNum(pl, "item.pcs_per_carton", k);
      let lineQty: Decimal;
      if (p.ok) {
        lineQty = new Decimal(c.value).times(p.value);
        lineRefs.push(factRef(pl, p.fact));
        lineTexts.push(`${fmtNum(c.value, lang)} CTN × ${fmtNum(p.value, lang)} PCS = ${fmtNum(lineQty.toNumber(), lang)}`);
      } else if (p.reason === "absent") {
        const q = readNum(pl, "item.quantity", k);
        if (!q.ok) { failed = fieldReview(ctx, "10", scope, pl, p, "item.pcs_per_carton", { responsible: "warehouse" }); break; }
        lineQty = new Decimal(q.value);
        lineRefs.push(factRef(pl, q.fact));
        lineTexts.push(`${fmtNum(c.value, lang)} CTN: ${fmtNum(q.value, lang)} PCS`);
      } else {
        failed = fieldReview(ctx, "10", scope, pl, p, "item.pcs_per_carton", { responsible: "warehouse" });
        break;
      }
      qty = qty.plus(lineQty);
      ctn = ctn.plus(c.value);
    }
    if (failed) {
      out.push(failed);
      continue;
    }
    const stated = readNum(pl, "total_quantity");
    if (!stated.ok) {
      out.push(fieldReview(ctx, "10", scope, pl, stated, "total_quantity", { responsible: "warehouse" }));
      continue;
    }
    const pk = readNum(pl, "total_packages");
    if (!pk.ok && pk.reason !== "absent") {
      out.push(fieldReview(ctx, "10", scope, pl, pk, "total_packages", { responsible: "warehouse" }));
      continue;
    }
    const qtyDiff = qty.minus(stated.value).toNumber();
    const pkDiff = pk.ok ? ctn.minus(pk.value).toNumber() : 0;
    const totalRef = factRef(pl, stated.fact);
    const otherRefs: FindingRef[] = [];
    for (const inv of docsOf(ctx, "INVOICE")) {
      const q = findFact(inv, "total_quantity");
      if (q) otherRefs.push(factRef(inv, q));
    }
    if (ctx.terms?.quantity != null) otherRefs.push(lcRef(ctx, "quantity", ctx.terms.quantity));
    const lineStr = lineTexts.join("; ");

    if (qtyDiff === 0 && pkDiff === 0) {
      out.push(
        mk("10", scope, {
          status: "ok",
          title: pick(lang, { ru: "Упаковка сходится", uz: "Qadoq mos keladi", en: "Packing adds up" }),
          message: pick(lang, {
            ru: `${docLabel(pl)}: ${lineStr} — совпадает с итогом ${fmtNum(stated.value, lang)} PCS${pk.ok ? ` и ${fmtNum(pk.value, lang)} мест` : ""}.`,
            uz: `${docLabel(pl)}: ${lineStr} — jami ${fmtNum(stated.value, lang)} PCS${pk.ok ? ` va ${fmtNum(pk.value, lang)} joy` : ""} bilan mos.`,
            en: `${docLabel(pl)}: ${lineStr} — matches the total ${fmtNum(stated.value, lang)} PCS${pk.ok ? ` and ${fmtNum(pk.value, lang)} packages` : ""}.`,
          }),
          details: { expected: stated.value, computed: qty.toNumber(), actual: qty.toNumber(), difference: 0, unit: "PCS" },
          refs: [...lineRefs, totalRef],
        }),
      );
      continue;
    }
    const parts: string[] = [];
    if (qtyDiff !== 0)
      parts.push(
        pick(lang, {
          ru: `По строкам: ${lineStr}${lines.length > 1 ? `, итого ${fmtNum(qty.toNumber(), lang)} шт.` : " шт."}, а в итоге листа указано ${fmtNum(stated.value, lang)} PCS (${fmtSigned(qtyDiff, lang)}). Внутреннее противоречие листа. Фактическая недопоставка пока не установлена.`,
          uz: `Qatorlar bo'yicha: ${lineStr}${lines.length > 1 ? `, jami ${fmtNum(qty.toNumber(), lang)} dona` : " dona"}, varaqa jamida esa ${fmtNum(stated.value, lang)} PCS (${fmtSigned(qtyDiff, lang)}). Varaqadagi ichki ziddiyat. Haqiqiy kam yetkazib berish hali aniqlanmagan.`,
          en: `Lines: ${lineStr}${lines.length > 1 ? `, total ${fmtNum(qty.toNumber(), lang)} pcs` : " pcs"}, while the list total says ${fmtNum(stated.value, lang)} PCS (${fmtSigned(qtyDiff, lang)}). Internal contradiction in the list. An actual short shipment is not established yet.`,
        }),
      );
    if (pkDiff !== 0 && pk.ok)
      parts.push(
        pick(lang, {
          ru: `Сумма коробок по строкам ${fmtNum(ctn.toNumber(), lang)}, а мест в итоге ${fmtNum(pk.value, lang)} (${fmtSigned(pkDiff, lang)}).`,
          uz: `Qatorlar bo'yicha qutilar ${fmtNum(ctn.toNumber(), lang)}, jamida joylar ${fmtNum(pk.value, lang)} (${fmtSigned(pkDiff, lang)}).`,
          en: `Cartons per lines ${fmtNum(ctn.toNumber(), lang)}, packages in the total ${fmtNum(pk.value, lang)} (${fmtSigned(pkDiff, lang)}).`,
        }),
      );
    if (qtyDiff !== 0) {
      const declared = otherRefs.filter((r) => r.value === stated.value).length;
      if (declared)
        parts.push(
          pick(lang, {
            ru: `Заявленный итог ${fmtNum(stated.value, lang)} совпадает со счётом и требованием LC.`,
            uz: `Ko'rsatilgan jami ${fmtNum(stated.value, lang)} hisob va LC talabi bilan mos.`,
            en: `The stated total ${fmtNum(stated.value, lang)} matches the invoice and the LC.`,
          }),
        );
    }
    const absDiff = Math.abs(qtyDiff !== 0 ? qtyDiff : pkDiff);
    out.push(
      mk("10", scope, {
        status: "discrepancy",
        severity: "major",
        title:
          qtyDiff !== 0
            ? pick(lang, { ru: `Разница в ${fmtNum(absDiff, lang)} шт.`, uz: `${fmtNum(absDiff, lang)} dona farq`, en: `Difference of ${fmtNum(absDiff, lang)} pcs` })
            : pick(lang, { ru: `Разница в ${fmtNum(absDiff, lang)} мест`, uz: `${fmtNum(absDiff, lang)} joy farq`, en: `Difference of ${fmtNum(absDiff, lang)} packages` }),
        message: parts.join(" "),
        action: pick(lang, {
          ru: "Запросите у склада ведомость упаковки. Если в коробке 100 штук, попросите склад выпустить новую версию листа. Если фактически 99, передайте вопрос ответственному за условия поставки.",
          uz: "Ombordan qadoqlash vedomostini so'rang. Agar qutida 100 dona bo'lsa, ombordan varaqaning yangi versiyasini chiqarishni so'rang. Agar haqiqatda 99 bo'lsa, masalani yetkazib berish shartlari bo'yicha mas'ulga topshiring.",
          en: "Ask the warehouse for the packing record. If a carton holds 100 pcs, have the warehouse issue a new version of the list. If it is actually 99, pass the issue to whoever owns the delivery terms.",
        }),
        responsible: "warehouse",
        details: {
          expected: stated.value,
          computed: qty.toNumber(),
          actual: qty.toNumber(),
          difference: qtyDiff !== 0 ? qtyDiff : pkDiff,
          unit: qtyDiff !== 0 ? "PCS" : "CTN",
          quantityDifference: qtyDiff,
          packagesDifference: pkDiff,
          computedPackages: ctn.toNumber(),
          statedPackages: pk.ok ? pk.value : null,
        },
        refs: [...lineRefs, totalRef, ...(pk.ok && pkDiff !== 0 ? [factRef(pl, pk.fact)] : []), ...otherRefs],
        affected: [pl.versionId],
      }),
    );
  }
  if (!out.length) {
    out.push(mk("10", "PACKING_LIST", { status: "not_applicable", title: pick(lang, { ru: "Нет упаковочного листа", uz: "Qadoqlash varaqasi yo'q", en: "No packing list" }), message: T.noDocs(lang, "PACKING_LIST"), details: { reason: "no_packing_list" } }));
  }
  return out;
}

/* ───────────── 11 ───────────── */

export function rule11(ctx: Ctx): Finding[] {
  const { lang } = ctx;
  const out: Finding[] = [];
  for (const d of ctx.docs) {
    const pairs: Array<{ itemKey: string | null }> = [];
    if (hasFact(d, "net_weight")) pairs.push({ itemKey: null });
    for (const k of itemKeys(d)) if (hasFact(d, "item.net_weight", k)) pairs.push({ itemKey: k });
    if (!pairs.length) continue;
    const scope = `${d.docType}:${d.documentKey}`;
    const subs: Sub[] = [];
    let failed: Finding | null = null;
    for (const p of pairs) {
      const nf = p.itemKey ? "item.net_weight" : "net_weight";
      const gf = p.itemKey ? "item.gross_weight" : "gross_weight";
      const n = readKg(d, nf, p.itemKey);
      if (!n.ok) { failed = fieldReview(ctx, "11", scope, d, n, nf, { responsible: "warehouse" }); break; }
      const g = readKg(d, gf, p.itemKey);
      if (!g.ok) {
        if (g.reason === "absent") continue;
        failed = fieldReview(ctx, "11", scope, d, g, gf, { responsible: "warehouse" });
        break;
      }
      const refs = [factRef(d, n.fact), factRef(d, g.fact)];
      const where = p.itemKey ? pick(lang, { ru: `строка ${p.itemKey}`, uz: `${p.itemKey}-qator`, en: `line ${p.itemKey}` }) : pick(lang, { ru: "итог", uz: "jami", en: "total" });
      if (n.value > g.value) {
        const diff = new Decimal(n.value).minus(g.value).toNumber();
        subs.push({
          status: "discrepancy",
          text: pick(lang, {
            ru: `${where}: нетто ${fmtNum(n.value, lang)} кг больше брутто ${fmtNum(g.value, lang)} кг на ${fmtNum(diff, lang)} кг.`,
            uz: `${where}: sof ${fmtNum(n.value, lang)} kg yalpi ${fmtNum(g.value, lang)} kg dan ${fmtNum(diff, lang)} kg ko'p.`,
            en: `${where}: net ${fmtNum(n.value, lang)} kg exceeds gross ${fmtNum(g.value, lang)} kg by ${fmtNum(diff, lang)} kg.`,
          }),
          refs,
          details: { net: n.value, gross: g.value, difference: diff },
        });
      } else {
        subs.push({
          status: "ok",
          text: pick(lang, {
            ru: `${where}: нетто ${fmtNum(n.value, lang)} кг ≤ брутто ${fmtNum(g.value, lang)} кг.`,
            uz: `${where}: sof ${fmtNum(n.value, lang)} kg ≤ yalpi ${fmtNum(g.value, lang)} kg.`,
            en: `${where}: net ${fmtNum(n.value, lang)} kg ≤ gross ${fmtNum(g.value, lang)} kg.`,
          }),
          refs,
          details: { net: n.value, gross: g.value },
        });
      }
    }
    if (failed) {
      out.push(failed);
      continue;
    }
    if (!subs.length) continue;
    const status = worst(subs);
    const bad = subs.find((s) => s.status === "discrepancy");
    out.push(
      mk("11", scope, {
        status,
        severity: status === "discrepancy" ? "major" : "info",
        title:
          status === "discrepancy"
            ? pick(lang, {
                ru: `Нетто больше брутто на ${fmtNum(bad!.details!.difference as number, lang)} кг`,
                uz: `Sof og'irlik yalpidan ${fmtNum(bad!.details!.difference as number, lang)} kg ko'p`,
                en: `Net exceeds gross by ${fmtNum(bad!.details!.difference as number, lang)} kg`,
              })
            : pick(lang, { ru: "Нетто не больше брутто", uz: "Sof og'irlik yalpidan oshmaydi", en: "Net does not exceed gross" }),
        message: `${docLabel(d)}: ${joinTexts(subs)}`,
        action:
          status === "discrepancy"
            ? pick(lang, {
                ru: "Запросите первичные данные склада (взвешивание). Не меняйте числа местами — исправление только новой версией документа.",
                uz: "Ombordan birlamchi ma'lumotlarni (tortish) so'rang. Raqamlarni almashtirmang — tuzatish faqat hujjatning yangi versiyasi bilan.",
                en: "Request the warehouse's primary weighing data. Do not swap the numbers — corrections only via a new document version.",
              })
            : null,
        responsible: status === "discrepancy" ? "warehouse" : null,
        details:
          status === "discrepancy"
            ? { expected: bad!.details!.gross as number, actual: bad!.details!.net as number, difference: bad!.details!.difference as number, unit: "kg" }
            : { unit: "kg" },
        refs: allRefs(subs),
        affected: status === "discrepancy" ? [d.versionId] : [],
      }),
    );
  }
  if (!out.length) {
    out.push(mk("11", "weights", { status: "not_applicable", title: pick(lang, { ru: "Нет пары нетто/брутто", uz: "Sof/yalpi juftligi yo'q", en: "No net/gross pair" }), message: T.noDocs(lang, "net/gross"), details: { reason: "no_weights" } }));
  }
  return out;
}

/* ───────────── 12 ───────────── */

export function rule12(ctx: Ctx): Finding[] {
  const { lang } = ctx;
  const out: Finding[] = [];
  const base = docsOf(ctx, "PACKING_LIST")[0] ?? docsOf(ctx, "CMR")[0] ?? null;
  const others = base ? ctx.docs.filter((d) => d !== base && ["CMR", "CERT_ORIGIN", "BILL_OF_LADING", "AIR_WAYBILL"].includes(d.docType)) : [];
  for (const d of others) {
    const scope = `${d.docType}:${d.documentKey}`;
    const subs: Sub[] = [];
    let failed: Finding | null = null;
    // packages
    if (hasFact(d, "total_packages") && hasFact(base!, "total_packages")) {
      const a = readNum(base!, "total_packages");
      const b = readNum(d, "total_packages");
      if (!a.ok) failed = fieldReview(ctx, "12", scope, base!, a, "total_packages", { responsible: "warehouse" });
      else if (!b.ok) failed = fieldReview(ctx, "12", scope, d, b, "total_packages", { responsible: "logistics" });
      else {
        const diff = new Decimal(b.value).minus(a.value).toNumber();
        subs.push({
          status: diff === 0 ? "ok" : "discrepancy",
          text: pick(lang, {
            ru: `Места: ${base!.label} — ${fmtNum(a.value, lang)}, ${d.label} — ${fmtNum(b.value, lang)}${diff ? ` (${fmtSigned(diff, lang)})` : ""}.`,
            uz: `Joylar: ${base!.label} — ${fmtNum(a.value, lang)}, ${d.label} — ${fmtNum(b.value, lang)}${diff ? ` (${fmtSigned(diff, lang)})` : ""}.`,
            en: `Packages: ${base!.label} — ${fmtNum(a.value, lang)}, ${d.label} — ${fmtNum(b.value, lang)}${diff ? ` (${fmtSigned(diff, lang)})` : ""}.`,
          }),
          refs: [factRef(base!, a.fact), factRef(d, b.fact)],
          details: { field: "total_packages", expected: a.value, actual: b.value, difference: diff },
        });
      }
    }
    if (!failed && hasFact(d, "gross_weight") && hasFact(base!, "gross_weight")) {
      const a = readKg(base!, "gross_weight");
      const b = readKg(d, "gross_weight");
      if (!a.ok) failed = fieldReview(ctx, "12", scope, base!, a, "gross_weight", { responsible: "warehouse" });
      else if (!b.ok) failed = fieldReview(ctx, "12", scope, d, b, "gross_weight", { responsible: "logistics" });
      else {
        const diff = new Decimal(b.value).minus(a.value).toNumber();
        const raw = b.fact.rawText && !/kg|кг/i.test(b.fact.rawText) && b.fact.rawText !== String(b.value) ? ` («${b.fact.rawText}»)` : "";
        subs.push({
          status: diff === 0 ? "ok" : "discrepancy",
          text: pick(lang, {
            ru: `Брутто: ${base!.label} — ${fmtNum(a.value, lang)} кг, ${d.label} — ${fmtNum(b.value, lang)} кг${raw}${diff ? ` (${fmtSigned(diff, lang)} кг)` : ""}.`,
            uz: `Yalpi: ${base!.label} — ${fmtNum(a.value, lang)} kg, ${d.label} — ${fmtNum(b.value, lang)} kg${raw}${diff ? ` (${fmtSigned(diff, lang)} kg)` : ""}.`,
            en: `Gross: ${base!.label} — ${fmtNum(a.value, lang)} kg, ${d.label} — ${fmtNum(b.value, lang)} kg${raw}${diff ? ` (${fmtSigned(diff, lang)} kg)` : ""}.`,
          }),
          refs: [factRef(base!, a.fact), factRef(d, b.fact)],
          details: { field: "gross_weight", expected: a.value, actual: b.value, difference: diff, unit: "kg" },
        });
      }
    }
    if (failed) {
      out.push(failed);
      continue;
    }
    if (!subs.length) continue;
    const status = worst(subs);
    const bad = subs.filter((s) => s.status === "discrepancy");
    out.push(
      mk("12", scope, {
        status,
        severity: status === "discrepancy" ? "major" : "info",
        title:
          status === "discrepancy"
            ? pick(lang, { ru: `${d.label} не совпадает с ${base!.label} по партии`, uz: `${d.label} partiya bo'yicha ${base!.label} bilan mos emas`, en: `${d.label} differs from ${base!.label} for the consignment` })
            : pick(lang, { ru: `${d.label}: партия совпадает`, uz: `${d.label}: partiya mos`, en: `${d.label}: consignment matches` }),
        message: joinTexts(subs),
        action:
          status === "discrepancy"
            ? pick(lang, {
                ru: "Если накладная на одну из нескольких машин, сравнивайте с её частью; иначе запросите разбивку у склада и перевозчика.",
                uz: "Agar yuk xati bir nechta mashinadan biriga bo'lsa, uning qismi bilan solishtiring; aks holda ombor va tashuvchidan taqsimotni so'rang.",
                en: "If the consignment note covers one of several trucks, compare with its share; otherwise request a breakdown from the warehouse and carrier.",
              })
            : null,
        responsible: status === "discrepancy" ? "logistics" : null,
        details: bad.length ? { ...(bad[0].details ?? {}), checks: subs.map((s) => s.details) } : { checks: subs.map((s) => s.details) },
        refs: allRefs(subs),
        affected: status === "discrepancy" ? [d.versionId] : [],
      }),
    );
  }
  if (!out.length) {
    out.push(mk("12", "consignment", { status: "not_applicable", title: pick(lang, { ru: "Нечего сопоставлять", uz: "Solishtiradigan narsa yo'q", en: "Nothing to cross-check" }), message: T.noDocs(lang, "PACKING_LIST + CMR"), details: { reason: "single_document" } }));
  }
  return out;
}

