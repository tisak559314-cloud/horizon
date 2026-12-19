/**
 * Cost of payment delay (spec p.10–12). decimal.js, simple interest, actual days / basis,
 * every interest payment rounded to cents (ROUND_HALF_UP).
 */
import Decimal from "decimal.js";
import type { DayBasis, DelayScenarioInput, DelayScenarioResult, Lang } from "../types";

/** One part of the bridge loan: borrowed on day `delay - days`, repaid from the late receipt. */
export interface BridgeTranche {
  amount: number;
  days: number;
  /** Interest of this part, rounded to cents (the bridge interest is the sum of these). */
  interest: number;
}

/**
 * The engine result plus the parts of the bridge loan (each part runs its own number of days). `bridgeLoan` keeps its
 * shape — `days` is the longest part — and `bridgeTranches` are in the order they are borrowed (earliest first);
 * empty when there is no bridge loan.
 */
export type DelayScenarioOutcome = DelayScenarioResult & { bridgeTranches: BridgeTranche[] };

/**
 * Bridge parts grouped by how long they run — for wording: two payments on day 5 are one «60 000 for 25 days».
 * Longest first; amounts added exactly (decimal.js).
 */
export function bridgePeriods(tranches: BridgeTranche[]): Array<{ amount: number; days: number }> {
  const byDays = new Map<number, Decimal>();
  for (const t of tranches) byDays.set(t.days, (byDays.get(t.days) ?? new D(0)).plus(t.amount));
  return [...byDays.entries()].sort((a, b) => b[0] - a[0]).map(([days, amount]) => ({ amount: amount.toNumber(), days }));
}

const D = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

function cents(x: Decimal.Value): number {
  return new D(x).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber();
}

/** principal × rate% × days / basis, rounded to cents. simpleInterest(350000, 12, 30, 365) === 3452.05 */
export function simpleInterest(principal: number, ratePct: number, days: number, basis: DayBasis): number {
  if (!principal || !ratePct || !days || days <= 0 || principal <= 0) return 0;
  return cents(new D(principal).times(ratePct).div(100).times(days).div(basis));
}

export function interestTable(principal: number, ratePct: number, days: number[], basis: DayBasis): Array<{ days: number; interest: number }> {
  return days.map((d) => ({ days: d, interest: simpleInterest(principal, ratePct, d, basis) }));
}

/** Interest saved when the delay shrinks from `fromDays` to `toDays` on the same debt (not "product savings"). */
export function delaySavings(principal: number, ratePct: number, fromDays: number, toDays: number, basis: DayBasis): number {
  return cents(new D(simpleInterest(principal, ratePct, fromDays, basis)).minus(simpleInterest(principal, ratePct, toDays, basis)));
}

/** Example from the spec (p.10–11). */
export const PDF_EXAMPLE_SCENARIO: DelayScenarioInput = {
  currency: "USD",
  openingBalance: 20000,
  expectedReceipt: 500000,
  delayDays: 30,
  loanToRepay: 350000,
  loanRatePct: 12,
  loanExtensionAllowed: true,
  payments: [
    { label: "Зарплаты", day: 5, amount: 45000 },
    { label: "Аренда и прочие счета", day: 5, amount: 15000 },
  ],
  bridgeRatePct: 18,
  basis: 365,
  extraCosts: [{ label: "Повторное оформление и доставка", amount: 150 }],
};

const LBL: Record<string, Record<Lang, string>> = {
  opening: { ru: "Начальный остаток", uz: "Boshlang'ich qoldiq", en: "Opening balance" },
  receipt: { ru: "Поступление в день 0", uz: "0-kuni tushum", en: "Receipt on day 0" },
  receiptLate: { ru: "Поступление в день 0", uz: "0-kuni tushum", en: "Receipt on day 0" },
  loan: { ru: "Возврат долга в день 0", uz: "0-kuni qarzni qaytarish", en: "Loan repayment on day 0" },
  loanExt: { ru: "Возврат долга (продлён)", uz: "Qarzni qaytarish (uzaytirilgan)", en: "Loan repayment (extended)" },
  bridge: { ru: "Новый заём на выплаты", uz: "To'lovlar uchun yangi qarz", en: "Bridge loan for payments" },
  day: { ru: "день", uz: "kun", en: "day" },
};

function fmt(x: number, currency: string, lang: Lang): string {
  const v = new D(x).toFixed(2);
  const [i, f] = v.split(".");
  const neg = i.startsWith("-");
  const digits = neg ? i.slice(1) : i;
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, lang === "en" ? "," : " ");
  const sym = currency === "USD" ? "$" : "";
  const body = `${grouped}${lang === "en" ? "." : ","}${f}`;
  return `${neg ? "−" : ""}${sym}${body}${sym ? "" : " " + currency}`;
}

/**
 * Compare "paid on time" with "paid `delayDays` later".
 *  - Mandatory payments are in both scenarios (no double counting).
 *  - If the loan can be extended, extra interest = loan × rate × delay; else the day-0 shortfall is bridged.
 *  - Cash gaps before the late receipt are covered by bridge tranches at `bridgeRatePct` until the receipt.
 * `delayed.endBalance` is the balance before any new loan (negative = deficit), `shortfall` its absolute value.
 */
export function computeDelayScenario(input: DelayScenarioInput, lang: Lang = "ru"): DelayScenarioOutcome {
  const { currency, basis } = input;
  const delay = Math.max(0, Math.floor(input.delayDays));
  const steps: string[] = [];
  const payments = [...input.payments].sort((a, b) => a.day - b.day);
  const paymentsTotal = payments.reduce((s, p) => s.plus(p.amount), new D(0));

  // on time
  const onTimeRows = [
    { label: LBL.opening[lang], amount: input.openingBalance },
    { label: LBL.receipt[lang], amount: input.expectedReceipt },
    { label: LBL.loan[lang], amount: -input.loanToRepay },
    ...payments.map((p) => ({ label: `${p.label} (${LBL.day[lang]} ${p.day})`, amount: -p.amount })),
  ];
  const onTimeEnd = new D(input.openingBalance).plus(input.expectedReceipt).minus(input.loanToRepay).minus(paymentsTotal).toNumber();

  // delayed: before the receipt arrives
  const delayedRows: Array<{ label: string; amount: number }> = [
    { label: LBL.opening[lang], amount: input.openingBalance },
    { label: LBL.receiptLate[lang], amount: 0 },
    { label: input.loanExtensionAllowed ? LBL.loanExt[lang] : LBL.loan[lang], amount: input.loanExtensionAllowed ? 0 : -input.loanToRepay },
  ];
  const tranches: Array<{ day: number; amount: Decimal }> = [];
  let bal = new D(input.openingBalance);
  if (!input.loanExtensionAllowed && input.loanToRepay > 0) {
    bal = bal.minus(input.loanToRepay);
    if (bal.isNegative()) {
      tranches.push({ day: 0, amount: bal.abs() });
      bal = new D(0);
    }
  }
  let preBridge = new D(input.openingBalance).minus(input.loanExtensionAllowed ? 0 : input.loanToRepay);
  for (const p of payments) {
    if (p.day < delay) {
      delayedRows.push({ label: `${p.label} (${LBL.day[lang]} ${p.day})`, amount: -p.amount });
      preBridge = preBridge.minus(p.amount);
      bal = bal.minus(p.amount);
      if (bal.isNegative()) {
        tranches.push({ day: Math.max(0, p.day), amount: bal.abs() });
        bal = new D(0);
      }
    }
  }
  const delayedEnd = preBridge.toNumber();
  const shortfall = preBridge.isNegative() ? preBridge.abs().toNumber() : 0;

  // bridge interest: each tranche until the late receipt, each rounded to cents
  let bridgeInterest = new D(0);
  let bridgeAmount = new D(0);
  const parts: BridgeTranche[] = [];
  for (const t of tranches) {
    const days = delay - t.day;
    const i = simpleInterest(t.amount.toNumber(), input.bridgeRatePct, days, basis);
    bridgeInterest = bridgeInterest.plus(i);
    bridgeAmount = bridgeAmount.plus(t.amount);
    parts.push({ amount: t.amount.toNumber(), days, interest: i });
    steps.push(`${fmt(t.amount.toNumber(), currency, lang)} × ${input.bridgeRatePct}% × ${days} / ${basis} = ${fmt(i, currency, lang)}`);
  }
  if (tranches.length) delayedRows.push({ label: LBL.bridge[lang], amount: bridgeAmount.toNumber() });
  const bridgeLoan = tranches.length
    ? { amount: bridgeAmount.toNumber(), days: Math.max(...parts.map((p) => p.days)), interest: cents(bridgeInterest) }
    : null;

  const loanExtraInterest = input.loanExtensionAllowed ? simpleInterest(input.loanToRepay, input.loanRatePct, delay, basis) : 0;
  if (loanExtraInterest > 0) {
    steps.unshift(`${fmt(input.loanToRepay, currency, lang)} × ${input.loanRatePct}% × ${delay} / ${basis} = ${fmt(loanExtraInterest, currency, lang)}`);
  }
  const extraCostsTotal = cents(input.extraCosts.reduce((s, c) => s.plus(c.amount), new D(0)));
  const totalExtraCost = cents(new D(loanExtraInterest).plus(bridgeLoan?.interest ?? 0).plus(extraCostsTotal));
  const balanceAfterCosts = cents(new D(onTimeEnd).minus(totalExtraCost));
  const costParts = [loanExtraInterest, bridgeLoan?.interest ?? 0, extraCostsTotal].filter((x) => x > 0);
  if (costParts.length) {
    steps.push(`${costParts.map((p) => fmt(p, currency, lang)).join(" + ")} = ${fmt(totalExtraCost, currency, lang)}`);
  }
  steps.push(`${fmt(onTimeEnd, currency, lang)} − ${fmt(totalExtraCost, currency, lang)} = ${fmt(balanceAfterCosts, currency, lang)}`);

  const zero = new D(input.loanToRepay).minus(input.openingBalance);
  const dayZeroShortfallIfNoExtension = input.loanToRepay > 0 ? (zero.isPositive() ? zero.toNumber() : 0) : null;

  return {
    onTime: { rows: onTimeRows, endBalance: onTimeEnd },
    delayed: { rows: delayedRows, endBalance: delayedEnd, shortfall },
    bridgeLoan,
    bridgeTranches: parts,
    loanExtraInterest,
    extraCostsTotal,
    totalExtraCost,
    balanceAfterCosts,
    dayZeroShortfallIfNoExtension,
    steps,
  };
}
