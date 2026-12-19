/** QA fixes in the tools: calculator validation, bridge tranches, form numbers, builder checks, rules view, chat helpers. */
import { describe, expect, it } from "vitest";
import { bridgePeriods, computeDelayScenario, PDF_EXAMPLE_SCENARIO } from "@/lib/engine";
import { tools } from "@/lib/i18n/dict/tools";
import { emptyForm, formFromInput, kitInputs, lcInvoiceNumber, sectionHasError, toDraftInput } from "./builder";
import { fieldErrors, isNoDelay, keepDays, keepMoney, missingEssentials, toScenarioInput, type FormState } from "./calc";
import { chatErrorText, starterQuestions } from "./DealChat";
import { checked } from "./DealCosts";
import { emptyPackageRow, formNum, parseNum, shippingDocCount, shippingDocs } from "./format";
import { matchesQuery, parseRulesView, rulesQuery } from "./rules-view";

const ids = () => {
  let i = 0;
  return () => ++i;
};
const ru = (k: string, v?: Record<string, string | number>) => {
  let s = tools.ru[k] ?? k;
  for (const [n, x] of Object.entries(v ?? {})) s = s.replace(`{${n}}`, String(x));
  return s;
};

const base: FormState = {
  currency: "USD",
  openingBalance: "",
  expectedReceipt: "500 000",
  delayDays: "30",
  loanToRepay: "",
  loanRatePct: "",
  loanExtensionAllowed: null,
  payments: [],
  bridgeRatePct: "",
  basis: 365,
  extraCosts: [],
};

describe("calculator fields (P2, AI-8, RM-2, DRD-08)", () => {
  it("keystroke filters keep only what the field can hold", () => {
    expect(keepMoney("-12a 000,5$")).toBe("12 000,5");
    expect(keepMoney("1 000.25")).toBe("1 000.25");
    expect(keepDays("-3e0")).toBe("30");
  });
  it("bad, negative and out-of-range values are field errors, in form order", () => {
    const e = fieldErrors({
      ...base,
      expectedReceipt: "0",
      openingBalance: "abc",
      delayDays: "400",
      loanRatePct: "120",
      payments: [{ id: 3, label: "", day: "5", amount: "" }],
      bridgeRatePct: "-5",
      extraCosts: [{ id: 7, label: "", amount: "x" }],
    });
    expect(e).toEqual({
      receipt: "positive",
      opening: "number",
      delay: "delayMax",
      rate: "rateMax",
      "pay.3.amount": "required",
      bridgeRate: "number",
      "cost.7.amount": "number",
    });
    expect(Object.keys(e)[0]).toBe("receipt");
  });
  it("a payment day over a year and a half-filled row are reported", () => {
    expect(fieldErrors({ ...base, payments: [{ id: 1, label: "", day: "400", amount: "10" }] })).toEqual({ "pay.1.day": "dayMax" });
    expect(fieldErrors({ ...base, payments: [{ id: 1, label: "", day: "", amount: "10" }] })).toEqual({ "pay.1.day": "required" });
    expect(fieldErrors({ ...base, payments: [{ id: 1, label: "", day: "", amount: "" }] })).toEqual({});
  });
  it("no total is computed while a filled field is wrong", () => {
    expect(toScenarioInput(base, String, String)).not.toBeNull();
    expect(toScenarioInput({ ...base, openingBalance: "abc" }, String, String)).toBeNull();
    expect(toScenarioInput({ ...base, delayDays: "400" }, String, String)).toBeNull();
  });
  it("delay 0 is an answer (no extra costs), not an empty form", () => {
    expect(isNoDelay({ ...base, delayDays: "0" })).toBe(true);
    expect(toScenarioInput({ ...base, delayDays: "0" }, String, String)).toBeNull();
    expect(isNoDelay({ ...base, delayDays: "0", expectedReceipt: "" })).toBe(false);
    expect(isNoDelay({ ...base, delayDays: "0", expectedReceipt: "0" })).toBe(false);
    expect(missingEssentials({ ...base, expectedReceipt: "", delayDays: "" })).toEqual(["receipt", "delay"]);
    expect(tools.ru["tools.calc.noDelay"]).toBe("Без задержки — дополнительных расходов нет");
  });
});

describe("bridge loan tranches (RM-3)", () => {
  it("the guide example: two parts borrowed the same day read as one «40 000 for 25 days»", () => {
    const r = computeDelayScenario(PDF_EXAMPLE_SCENARIO, "ru");
    expect(r.bridgeTranches.map((t) => ({ amount: t.amount, days: t.days }))).toEqual([
      { amount: 25000, days: 25 },
      { amount: 15000, days: 25 },
    ]);
    expect(r.bridgeLoan?.days).toBe(25);
    expect(r.bridgeLoan).toEqual({ amount: 40000, days: 25, interest: 493.15 });
    expect(bridgePeriods(r.bridgeTranches)).toEqual([{ amount: 40000, days: 25 }]);
  });
  it("two shortfalls on different days are two parts; the interest is their sum", () => {
    const r = computeDelayScenario(
      {
        ...PDF_EXAMPLE_SCENARIO,
        openingBalance: 0,
        loanToRepay: 0,
        delayDays: 30,
        payments: [
          { label: "A", day: 5, amount: 10000 },
          { label: "B", day: 20, amount: 20000 },
        ],
        extraCosts: [],
      },
      "ru",
    );
    const b = { ...r.bridgeLoan!, tranches: r.bridgeTranches };
    expect(b.tranches.map((t) => [t.amount, t.days])).toEqual([
      [10000, 25],
      [20000, 10],
    ]);
    expect(b.amount).toBe(30000);
    expect(b.days).toBe(25);
    expect(b.interest).toBe(Number((b.tranches[0].interest + b.tranches[1].interest).toFixed(2)));
    expect(bridgePeriods(b.tranches)).toEqual([
      { amount: 10000, days: 25 },
      { amount: 20000, days: 10 },
    ]);
  });
  it("parts of the same length are worded as one", () => {
    expect(
      bridgePeriods([
        { amount: 0.1, days: 5, interest: 0 },
        { amount: 0.2, days: 5, interest: 0 },
        { amount: 7, days: 9, interest: 0 },
      ]),
    ).toEqual([
      { amount: 7, days: 9 },
      { amount: 0.3, days: 5 },
    ]);
  });
});

describe("form numbers (AI-11)", () => {
  it("typed style per language, and they read back the same", () => {
    expect(formNum(100000)).toBe("100 000");
    expect(formNum(4800.5)).toBe("4 800,5");
    expect(formNum(4800.5, "en")).toBe("4,800.5");
    expect(formNum(0.125)).toBe("0.125");
    expect(formNum(null)).toBe("");
    for (const n of [0, 5, 99, 1000, 4800.5, 2.75, 0.125, 1234567.89]) {
      expect(parseNum(formNum(n, "ru"))).toBe(n);
      expect(parseNum(formNum(n, "uz"))).toBe(n);
    }
  });
  it("«Изменить данные» brings numbers back as they were typed", () => {
    const f = formFromInput({ quantity: 100000, unitPrice: 2.5, netWeightKg: 4800.5, packages: [{ cartons: 1000, pcsPerCarton: 99 }] }, ids(), "ru");
    expect(f.quantity).toBe("100 000");
    expect(f.unitPrice).toBe("2,5");
    expect(f.netWeightKg).toBe("4 800,5");
    expect(f.packages[0].cartons).toBe("1 000");
    expect(toDraftInput("INVOICE", f).input).toMatchObject({ quantity: 100000, unitPrice: 2.5 });
  });
});

describe("builder checks (AI-2, AI-3, AI-12, DRD-10)", () => {
  it("quantity and price must be more than zero; rows too", () => {
    const f = emptyForm(ids());
    f.quantity = "0";
    f.unitPrice = "5";
    expect(toDraftInput("INVOICE", f).errors).toEqual({ quantity: "positive" });
    f.quantity = "10";
    f.unitPrice = "0,00";
    expect(toDraftInput("INVOICE", f).errors).toEqual({ unitPrice: "positive" });
    const g = emptyForm(ids());
    g.packages = [{ id: 1, ...emptyPackageRow(), cartons: "0", pcsPerCarton: "10" }];
    g.netWeightKg = "1";
    g.grossWeightKg = "2";
    expect(toDraftInput("PACKING_LIST", g).errors).toMatchObject({ "packages.0": "row" });
    expect(kitInputs({ ...g, quantity: "0" }).errors).toMatchObject({ quantity: "positive" });
  });
  it("a section with a red field is not «done»", () => {
    expect(sectionHasError("qtyPrice", { quantity: "positive" })).toBe(true);
    expect(sectionHasError("packages", { "packages.2": "row" })).toBe(true);
    expect(sectionHasError("weights", { quantity: "positive" })).toBe(false);
    expect(sectionHasError("ids", { docDate: "date" })).toBe(true);
  });
  it("date error names the format the field uses", () => {
    expect(tools.ru["tools.b.err.date"]).toContain("дд.мм.гггг");
    expect(tools.uz["tools.b.err.date"]).toContain("kk.oo.yyyy");
    expect(tools.en["tools.b.err.date"]).toContain("dd.mm.yyyy");
  });
  it("the invoice number the LC quotes is found, never guessed", () => {
    const doc = (description: string) => ({ description }) as never;
    expect(lcInvoiceNumber({ requiredDocuments: [doc("CERTIFICATE OF ORIGIN INDICATING INVOICE NUMBER INV-045")], additionalConditions: [] })).toBe("INV-045");
    expect(lcInvoiceNumber({ requiredDocuments: [], additionalConditions: [{ text: "ALL DOCUMENTS MUST SHOW INVOICE NO. 2026/17" } as never] })).toBe("2026/17");
    expect(lcInvoiceNumber({ requiredDocuments: [doc("SIGNED COMMERCIAL INVOICE IN 3 COPIES")], additionalConditions: [] })).toBeNull();
    expect(lcInvoiceNumber({ requiredDocuments: [doc("INVOICE NO. A-1"), doc("INVOICE NO. B-2")], additionalConditions: [] })).toBeNull();
    expect(tools.ru["tools.b.numberPh.INVOICE"]).not.toContain("INV-046");
  });
});

describe("rules view (P9, AI-13)", () => {
  it("filters live in the address and come back from it", () => {
    const v = parseRulesView({ q: "вес", g: "money", crit: "1", sort: "num" });
    expect(v).toEqual({ q: "вес", cat: "money", critOnly: true, byNum: true });
    expect(rulesQuery(v)).toBe("?q=%D0%B2%D0%B5%D1%81&g=money&crit=1&sort=num");
    expect(parseRulesView(new URLSearchParams(rulesQuery(v)))).toEqual(v);
    expect(parseRulesView({ g: "junk", crit: "yes" })).toEqual({ q: "", cat: "all", critOnly: false, byNum: false });
    expect(rulesQuery({ q: " ", cat: "all", critOnly: false, byNum: false })).toBe("");
  });
  it("search finds word forms and every word of the query", () => {
    expect(matchesQuery(["Подписи и печати на документах"], "подпись")).toBe(true);
    expect(matchesQuery(["Подписи и печати на документах"], "печать подпись")).toBe(true);
    expect(matchesQuery(["Подписи и печати"], "вес")).toBe(false);
    expect(matchesQuery(["Ст. 30 UCP 600"], "ucp 600")).toBe(true);
    expect(matchesQuery(["Ёмкость"], "емкость")).toBe(true);
  });
  it("rule 09 agrees with UCP 600 art. 30(b) in every language", () => {
    expect(tools.ru["tools.rules.r.09"]).toContain("30(b)");
    expect(tools.ru["tools.rules.r.09"]).not.toContain("сам по себе не даётся");
    expect(tools.uz["tools.rules.r.09"]).toContain("30(b)");
    expect(tools.en["tools.rules.r.09"]).toContain("30(b)");
  });
});

describe("deal helpers (DRD-02, CRIT-6, DRD-05, DRD-11, AI-4)", () => {
  it("the fee is «checked» only after a run", () => {
    expect(checked(null, null)).toBe(false);
    expect(checked({ result: null } as never, { discrepantDocuments: 0 } as never)).toBe(false);
    expect(checked({ result: {} } as never, { discrepantDocuments: 0 } as never)).toBe(true);
    expect(checked(null, { discrepantDocuments: 2 } as never)).toBe(true);
  });
  it("documents count = current shipping documents, LC left out", () => {
    const docs = [
      { superseded: false, docType: "LC", documentKey: "lc" },
      { superseded: false, docType: "LC_AMENDMENT", documentKey: "lc-a1" },
      { superseded: false, docType: "INVOICE", documentKey: "inv" },
      { superseded: true, docType: "INVOICE", documentKey: "inv" },
      { superseded: false, docType: "PACKING_LIST", documentKey: "pl" },
    ];
    expect(shippingDocs(docs)).toHaveLength(2);
    expect(shippingDocCount(docs)).toBe(2);
  });
  it("starter questions follow the deal: «Объясни расхождения» only with open discrepancies", () => {
    expect(starterQuestions(null, ru)[2]).toBe("Что сделать на этой неделе?");
    expect(starterQuestions({ latestRun: { result: { summary: { discrepancy: 0 } } } } as never, ru)[2]).toBe("Что сделать на этой неделе?");
    expect(starterQuestions({ latestRun: { result: { summary: { discrepancy: 2 } } } } as never, ru)[2]).toBe("Объясни расхождения");
  });
  it("a network failure is said in the user's language", () => {
    expect(chatErrorText(new TypeError("Failed to fetch"), ru, true)).toBe(tools.ru["tools.chat.offline"]);
    expect(chatErrorText(new Error("Load failed"), ru, false)).toBe(tools.ru["tools.chat.offline"]);
    expect(chatErrorText(new Error("Load failed"), ru, true)).toBe(tools.ru["tools.chat.error"]);
  });
});
