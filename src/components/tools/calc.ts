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

/**
 * Form → engine input. null until the two essentials (receipt and delay) are entered.
 * The loan counts only after «продлит ли банк кредит» is answered (until then it is left out, see loanPending).
 */
export function toScenarioInput(f: FormState, fallbackLabel: (i: number) => string, costLabel: (i: number) => string): DelayScenarioInput | null {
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
