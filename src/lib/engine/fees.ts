/**
 * Bank fee estimates (spec p.9). Tariff items as published; every line says how to read it.
 * Fees are counted per DOCUMENT with discrepancies, not per finding.
 */
import Decimal from "decimal.js";
import type { BankFeeEstimate, BankRole, Finding, Lang } from "../types";
import { fmtNum, pick } from "./messages";

/** Base calculation value (БРВ) from 01.09.2026, UZS. */
export const BRV_UZS = 440000;

const EXECUTING_ROLES: BankRole[] = ["nominated", "paying", "negotiating", "confirming"];

/** Unique documents that have at least one open discrepancy (two findings on one PL → 1). */
export function discrepantDocumentCount(findings: Finding[]): number {
  const ids = new Set<string>();
  for (const f of findings) {
    if (f.status !== "discrepancy") continue;
    for (const id of f.affectedDocumentVersionIds) if (id) ids.add(id);
  }
  return ids.size;
}

export function estimateBankFees(opts: {
  bank: "KDB" | "TRUSTBANK" | "OTHER";
  role: BankRole;
  lcAmount: number;
  currency: string;
  discrepantDocuments: number;
  lang?: Lang;
}): BankFeeEstimate[] {
  const lang = opts.lang ?? "ru";
  const n = Math.max(0, Math.floor(opts.discrepantDocuments));
  const roleKnown = opts.role !== "unknown";
  const executing = EXECUTING_ROLES.includes(opts.role);
  const out: BankFeeEstimate[] = [];
  const uzs = (x: number) => `${fmtNum(x, lang)} ${pick(lang, { ru: "сум", uz: "so'm", en: "UZS" })}`;

  if (opts.bank === "KDB") {
    const bank = "KDB Bank Uzbekistan";
    const perDoc = 3 * BRV_UZS;
    out.push({
      bank,
      tariffItem: "KDB 9.2.10",
      conditional: !executing,
      discrepantDocuments: n,
      amountUzs: perDoc * n,
      amountUsd: null,
      formula: `3 × ${fmtNum(BRV_UZS, lang)} × ${n} = ${uzs(perDoc * n)}`,
      note: executing
        ? pick(lang, {
            ru: "3 БРВ за каждый документ с расхождениями, когда KDB исполняет LC (назначенный / исполняющий банк). Две ошибки в одном документе — одна комиссия.",
            uz: "KDB LC ni ijro etganda (tayinlangan / ijrochi bank) nomuvofiqlikka ega har bir hujjat uchun 3 BHM. Bitta hujjatdagi ikki xato — bitta komissiya.",
            en: "3 BCV per document with discrepancies when KDB acts as nominated / paying bank. Two errors in one document mean one fee.",
          })
        : pick(lang, {
            ru: "Условный пример: роль банка не подтверждена как исполняющая, комиссия автоматически не начисляется. Уточните роль KDB в аккредитиве.",
            uz: "Shartli misol: bank roli ijrochi sifatida tasdiqlanmagan, komissiya avtomatik hisoblanmaydi. LC da KDB rolini aniqlang.",
            en: "Conditional example: the bank's role is not confirmed as executing, so no fee is charged automatically. Confirm KDB's role under the LC.",
          }),
    });
    out.push({
      bank,
      tariffItem: "KDB 9.2.1",
      conditional: true,
      discrepantDocuments: 0,
      amountUzs: 4 * BRV_UZS,
      amountUsd: 150,
      formula: `4 × ${fmtNum(BRV_UZS, lang)} = ${uzs(4 * BRV_UZS)} ${pick(lang, { ru: "или $150 для иностранного плательщика", uz: "yoki xorijiy to'lovchi uchun $150", en: "or $150 for a foreign payer" })}`,
      note: pick(lang, {
        ru: "Авизование аккредитива — справочно. Эта услуга оплачивается и без ошибок, это не штраф за расхождение.",
        uz: "Akkreditivni avizolash — ma'lumot uchun. Bu xizmat xatosiz ham to'lanadi, nomuvofiqlik uchun jarima emas.",
        en: "LC advising — for reference. Charged even without errors; it is not a discrepancy fee.",
      }),
    });
    const pct = new Decimal(opts.lcAmount || 0).times("0.001").toDecimalPlaces(2).toNumber();
    out.push({
      bank,
      tariffItem: "KDB 9.2.3",
      conditional: true,
      discrepantDocuments: 0,
      amountUzs: null,
      amountUsd: opts.currency === "USD" ? pct : null,
      formula: `0,1% × ${fmtNum(opts.lcAmount, lang)} ${opts.currency} = ${fmtNum(pct, lang, { money: true })} ${opts.currency}; min 3 × ${fmtNum(BRV_UZS, lang)} = ${uzs(3 * BRV_UZS)}`,
      note: pick(lang, {
        ru: "Проверка документов банком — справочно. Не считается экономией: проверка банка может понадобиться и после сервиса. Валютную сумму банк пересчитывает по курсу ЦБ на день операции.",
        uz: "Hujjatlarni bank tomonidan tekshirish — ma'lumot uchun. Tejash hisoblanmaydi: xizmatdan keyin ham bank tekshiruvi kerak bo'lishi mumkin. Valyuta summasi operatsiya kunidagi MB kursi bo'yicha qayta hisoblanadi.",
        en: "Bank document examination — for reference. Not a saving: the bank may still examine after the service. Foreign currency is converted at the CBU rate on the day.",
      }),
    });
  } else if (opts.bank === "TRUSTBANK") {
    const fee = Decimal.max(new Decimal(opts.lcAmount || 0).times("0.0015"), 100).toDecimalPlaces(2).toNumber();
    out.push({
      bank: "Trustbank",
      tariffItem: "Trustbank 2.2.3",
      conditional: !roleKnown,
      discrepantDocuments: n,
      amountUzs: null,
      amountUsd: opts.currency === "USD" ? fee : null,
      formula: `max(0,15% × ${fmtNum(opts.lcAmount, lang)} ${opts.currency}; 100 USD) = ${fmtNum(fee, lang, { money: true })} ${opts.currency === "USD" ? "USD" : opts.currency}`,
      note: pick(lang, {
        ru: "Проверка экспортного комплекта — это плата за проверку, а не за расхождения. Пункт 2.1.6 относится к импорту и на экспорт не переносится. В сумах — по курсу ЦБ на день операции.",
        uz: "Eksport to'plamini tekshirish — bu nomuvofiqlik uchun emas, tekshiruv uchun to'lov. 2.1.6-band importga tegishli va eksportga qo'llanilmaydi. So'mda — operatsiya kunidagi MB kursi bo'yicha.",
        en: "Export set examination — a fee for checking, not for discrepancies. Item 2.1.6 is for imports and is not applied to exports. In UZS at the CBU rate on the day.",
      }),
    });
  } else {
    out.push({
      bank: pick(lang, { ru: "Другой банк", uz: "Boshqa bank", en: "Other bank" }),
      tariffItem: "—",
      conditional: true,
      discrepantDocuments: n,
      amountUzs: 3 * BRV_UZS * n,
      amountUsd: null,
      formula: `${pick(lang, { ru: "пример по KDB 9.2.10", uz: "KDB 9.2.10 bo'yicha misol", en: "example per KDB 9.2.10" })}: 3 × ${fmtNum(BRV_UZS, lang)} × ${n} = ${uzs(3 * BRV_UZS * n)}`,
      note: pick(lang, {
        ru: "Тариф вашего банка не загружен. Сумма — условный пример; уточните тариф, роль банка и плательщика комиссии.",
        uz: "Bankingiz tarifi yuklanmagan. Summa — shartli misol; tarif, bank roli va komissiya to'lovchisini aniqlang.",
        en: "Your bank's tariff is not loaded. The amount is a conditional example; confirm the tariff, bank role and who pays the fee.",
      }),
    });
  }
  return out;
}
