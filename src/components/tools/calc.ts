/**
 * Delay calculator form model (pure): string inputs → engine DelayScenarioInput. Tested in tools.test.ts.
 */
import type { DayBasis, DelayScenarioInput } from "@/lib/types";
import { parseInt0, parseNum } from "./format";

export interface PaymentRow {
  id: number;
  label: string;
  day: string;
  amount: string;
}
export interface CostRow {
  id: number;
  label: string;
  amount: string;
}
export interface FormState {
  currency: string;
  openingBalance: string;
  expectedReceipt: string;
  delayDays: string;
  loanToRepay: string;
  loanRatePct: string;
  /** null until the person answers — a material assumption is never picked for them. */
  loanExtensionAllowed: boolean | null;
  payments: PaymentRow[];
  bridgeRatePct: string;
  basis: DayBasis;
  extraCosts: CostRow[];
}

/** Longest delay the calculator takes: a year. Beyond that the simple-interest model is not a sensible answer. */
export const MAX_DELAY_DAYS = 365;
/** Annual rates above this are almost certainly a typo (an extra zero). */
export const MAX_RATE_PCT = 100;

/**
 * Why a typed value cannot be used. i18n: `tools.calc.err.<code>`.
 *  number — not a number we can read; positive — must be more than zero; delayMax / dayMax — more than a year;
 *  rateMax — over 100% a year; required — the other half of a payment row is filled, this one is empty.
 */
export type CalcErr = "number" | "positive" | "delayMax" | "dayMax" | "rateMax" | "required";
/** Keys: receipt, opening, delay, loan, rate, bridgeRate, `pay.<id>.day`, `pay.<id>.amount`, `cost.<id>.amount`. */
export type CalcErrors = Partial<Record<string, CalcErr>>;

/** Keystroke filters: money and rates keep digits, spaces and the decimal separators; days keep digits only. */
export const keepMoney = (v: string): string => v.replace(/[^\d\s.,\u00a0\u202f]/g, "");
export const keepDays = (v: string): string => v.replace(/\D/g, "");

/**
 * Field checks. An empty field is never an error (it is either optional or «still needed», see `missingEssentials`);
 * a filled one that cannot be used is — so a total is never computed from a value we silently dropped.
 */
export function fieldErrors(f: FormState): CalcErrors {
  const e: CalcErrors = {};
  const filled = (v: string) => v.trim() !== "";
  const money = (key: string, v: string, positive: boolean) => {
    if (!filled(v)) return;
    const n = parseNum(v);
    if (n === null) e[key] = "number";
    else if (positive && n <= 0) e[key] = "positive";
  };
  const rate = (key: string, v: string) => {
    if (!filled(v)) return;
    const n = parseNum(v);
    if (n === null) e[key] = "number";
    else if (n > MAX_RATE_PCT) e[key] = "rateMax";
  };
  // keys are added in the order of the form, so the first error is the first field on screen
  money("receipt", f.expectedReceipt, true);
  money("opening", f.openingBalance, false);
  if (filled(f.delayDays)) {
    const d = parseInt0(f.delayDays);
    if (d === null) e.delay = "number";
    else if (d > MAX_DELAY_DAYS) e.delay = "delayMax";
  }
  money("loan", f.loanToRepay, false);
  rate("rate", f.loanRatePct);
  for (const p of f.payments) {
    const dk = `pay.${p.id}.day`;
    const ak = `pay.${p.id}.amount`;
    if (!filled(p.day) && !filled(p.amount)) continue; // a row just added
    if (!filled(p.day)) e[dk] = "required";
    else {
      const d = parseInt0(p.day);
      if (d === null) e[dk] = "number";
      else if (d > MAX_DELAY_DAYS) e[dk] = "dayMax";
    }
    if (!filled(p.amount)) e[ak] = "required";
    else if (parseNum(p.amount) === null) e[ak] = "number";
  }
  rate("bridgeRate", f.bridgeRatePct);
  for (const c of f.extraCosts) money(`cost.${c.id}.amount`, c.amount, false);
  return e;
}

/** What the first answer still needs: the receipt and the delay (empty fields only — a bad value is an error). */
export function missingEssentials(f: FormState): Array<"receipt" | "delay"> {
  return [...(f.expectedReceipt.trim() ? [] : (["receipt"] as const)), ...(f.delayDays.trim() ? [] : (["delay"] as const))];
}

/** Receipt and delay are entered and valid, and the delay is 0: the payment is on time — no extra costs. */
export function isNoDelay(f: FormState): boolean {
  const e = fieldErrors(f);
  return !e.receipt && !e.delay && !!f.expectedReceipt.trim() && parseInt0(f.delayDays) === 0;
}

/**
 * Form → engine input. null until the two essentials (receipt and delay > 0) are entered, and while any filled field
 * holds a value that cannot be used (no partial totals). Empty optional fields count as 0.
 * The loan counts only after «продлит ли банк кредит» is answered (until then it is left out, see loanPending).
 */
export function toScenarioInput(f: FormState, fallbackLabel: (i: number) => string, costLabel: (i: number) => string): DelayScenarioInput | null {
  if (Object.keys(fieldErrors(f)).length) return null;
  const receipt = parseNum(f.expectedReceipt);
  const delay = parseInt0(f.delayDays);
  if (receipt === null || receipt <= 0 || delay === null || delay <= 0) return null;
  return {
    currency: f.currency,
    openingBalance: parseNum(f.openingBalance) ?? 0,
    expectedReceipt: receipt,
    delayDays: delay,
    loanToRepay: f.loanExtensionAllowed === null ? 0 : (parseNum(f.loanToRepay) ?? 0),
    loanRatePct: parseNum(f.loanRatePct) ?? 0,
    loanExtensionAllowed: f.loanExtensionAllowed ?? true,
    payments: f.payments
      .map((p, i) => ({ label: p.label.trim() || fallbackLabel(i), day: parseInt0(p.day), amount: parseNum(p.amount) }))
      // rows left empty are skipped; half-filled rows are errors above and never reach here
      .filter((p): p is { label: string; day: number; amount: number } => p.day !== null && p.amount !== null && p.amount > 0),
    bridgeRatePct: parseNum(f.bridgeRatePct) ?? 0,
    basis: f.basis,
    extraCosts: f.extraCosts
      .map((c, i) => ({ label: c.label.trim() || costLabel(i), amount: parseNum(c.amount) }))
      .filter((c): c is { label: string; amount: number } => c.amount !== null && c.amount > 0),
  };
}

/** A loan is typed in, but whether the bank extends it is not answered yet — the loan is not in the result. */
export function loanPending(f: FormState): boolean {
  const loan = parseNum(f.loanToRepay);
  return f.loanExtensionAllowed === null && loan !== null && loan > 0;
}
