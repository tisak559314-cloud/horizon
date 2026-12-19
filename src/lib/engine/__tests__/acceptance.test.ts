/** Acceptance tests from the spec p.20 (01–10, 13, 14). */
import { describe, expect, it } from "vitest";
import {
  computeDelayScenario, diffRuns, discrepantDocumentCount, estimateBankFees, runChecks,
} from "@/lib/engine";
import {
  makeAmendment, plV2, referenceCheckInput, referenceDocs, referenceTerms, removeDoc, replaceDoc, scenarioPL99, setFact,
} from "@/lib/fixtures/lc2026001";
import type { CheckResult, Finding } from "@/lib/types";

const open = (r: CheckResult) => r.findings.filter((f) => f.status === "discrepancy" || f.status === "needs_review");
const disc = (r: CheckResult) => r.findings.filter((f) => f.status === "discrepancy");
const byRule = (r: CheckResult, code: string) => r.findings.filter((f) => f.ruleCode === code);
const ALL_RULES = Array.from({ length: 18 }, (_, i) => String(i + 1).padStart(2, "0"));

describe("acceptance 01 — reference set", () => {
  const r = runChecks(referenceCheckInput());
  it("has no invented conflicts", () => {
    expect(open(r)).toEqual([]);
    expect(r.summary.discrepancy).toBe(0);
    expect(r.summary.needs_review).toBe(0);
    expect(r.coverage.complete).toBe(true);
  });
  it("reports all 18 rules", () => {
    const codes = new Set(r.findings.map((f) => f.ruleCode));
    for (const c of ALL_RULES) expect(codes.has(c as Finding["ruleCode"])).toBe(true);
  });
  it("lists manual checks separately and ends with the final line", () => {
    expect(r.coverage.manualChecks.length).toBeGreaterThan(0);
    expect(r.coverage.manualChecks.join(" ")).toMatch(/оригинал/);
    expect(r.finalLine).toBe(
      "По выполненным автоматическим проверкам открытых расхождений нет. Проверьте оригиналы и отметки перевозчика. Окончательное решение принимает банк.",
    );
    expect(r.finalLine).not.toMatch(/оплат|гарант/);
  });
  it("does not mutate the inputs", () => {
    const input = referenceCheckInput();
    const snapshot = JSON.stringify(input);
    runChecks(input);
    expect(JSON.stringify(input)).toBe(snapshot);
  });
  it("finding keys are unique and stable", () => {
    const keys = r.findings.map((f) => f.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(runChecks(referenceCheckInput()).findings.map((f) => f.key)).toEqual(keys);
  });
});

describe("acceptance 02 — PL line 99 per carton", () => {
  const r = runChecks(referenceCheckInput({ documents: scenarioPL99() }));
  it("produces exactly one discrepancy, on rule 10", () => {
    expect(disc(r)).toHaveLength(1);
    expect(r.summary.needs_review).toBe(0);
    const f = disc(r)[0];
    expect(f.ruleCode).toBe("10");
    expect(f.key).toBe("10:PACKING_LIST:pl-01");
    expect(f.details.difference).toBe(-1000);
    expect(f.details.computed).toBe(99000);
    expect(f.details.expected).toBe(100000);
    expect(f.title).toBe("Разница в 1 000 шт.");
    expect(f.responsible).toBe("warehouse");
    expect(f.action).toMatch(/Запросите у склада ведомость упаковки/);
  });
  it("refs point to the line, the PL total, the invoice and the LC", () => {
    const f = disc(r)[0];
    expect(f.refs.some((x) => x.docType === "PACKING_LIST" && x.itemKey === "1" && x.quote === "1 000 CTN x 99 PCS")).toBe(true);
    expect(f.refs.some((x) => x.docType === "PACKING_LIST" && x.field === "total_quantity" && x.value === 100000)).toBe(true);
    expect(f.refs.some((x) => x.docType === "INVOICE" && x.field === "total_quantity")).toBe(true);
    expect(f.refs.some((x) => x.docType === "LC" && x.field === "quantity")).toBe(true);
    expect(f.affectedDocumentVersionIds).toEqual(["dv-pl-01-v1"]);
  });
  it("rule 09 compares stated totals and stays ok (no second signal for the same cause)", () => {
    expect(byRule(r, "09").every((f) => f.status === "ok")).toBe(true);
  });
  it("never changes the number", () => {
    const docs = scenarioPL99();
    runChecks(referenceCheckInput({ documents: docs }));
    expect(docs.find((d) => d.docType === "PACKING_LIST")!.facts.find((f) => f.field === "item.pcs_per_carton")!.value).toBe(99);
  });
  it("unreadable pcs per carton → needs review, no difference", () => {
    const docs = setFact(referenceDocs(), "PACKING_LIST", "item.pcs_per_carton", null, { itemKey: "1", rawText: "9? PCS", status: "unreadable" });
    const rr = runChecks(referenceCheckInput({ documents: docs }));
    const f = byRule(rr, "10")[0];
    expect(f.status).toBe("needs_review");
    expect(f.details.difference).toBeUndefined();
    expect(rr.coverage.complete).toBe(false);
  });
});

describe("acceptance 03 — net 22 000 > gross 21 000", () => {
  const docs = setFact(referenceDocs(), "PACKING_LIST", "net_weight", 22000, { rawText: "22 000 kg", unit: "kg" });
  const r = runChecks(referenceCheckInput({ documents: docs }));
  it("rule 11 discrepancy of 1 000 kg, values unchanged", () => {
    expect(disc(r)).toHaveLength(1);
    const f = disc(r)[0];
    expect(f.ruleCode).toBe("11");
    expect(f.details.difference).toBe(1000);
    expect(f.details.actual).toBe(22000);
    expect(f.details.expected).toBe(21000);
    expect(f.details.unit).toBe("kg");
    expect(docs.find((d) => d.docType === "PACKING_LIST")!.facts.find((f) => f.field === "net_weight")!.value).toBe(22000);
  });
});

describe("acceptance 04 — CMR gross written as 21 t", () => {
  it("raw '21 t' normalized to 21 000 kg → no alarm", () => {
    const docs = setFact(referenceDocs(), "CMR", "gross_weight", 21000, { rawText: "21 t", unit: "kg" });
    const r = runChecks(referenceCheckInput({ documents: docs }));
    expect(open(r)).toEqual([]);
  });
  it("value 21 with unit t → no alarm", () => {
    const docs = setFact(referenceDocs(), "CMR", "gross_weight", 21, { rawText: "21 t", unit: "t" });
    const r = runChecks(referenceCheckInput({ documents: docs }));
    expect(open(r)).toEqual([]);
  });
  it("text value '21 t' → no alarm", () => {
    const docs = setFact(referenceDocs(), "CMR", "gross_weight", "21 t", { rawText: "21 t", unit: null });
    const r = runChecks(referenceCheckInput({ documents: docs }));
    expect(open(r)).toEqual([]);
  });
  it("22 t would be a rule 12 discrepancy", () => {
    const docs = setFact(referenceDocs(), "CMR", "gross_weight", 22, { rawText: "22 t", unit: "t" });
    const r = runChecks(referenceCheckInput({ documents: docs }));
    expect(disc(r).map((f) => f.ruleCode)).toEqual(["12"]);
  });
});

describe("acceptance 05 — required certificate removed", () => {
  const r = runChecks(referenceCheckInput({ documents: removeDoc(referenceDocs(), "CERT_ORIGIN") }));
  it("rule 02 asks for the document, set not complete", () => {
    const f = byRule(r, "02").find((x) => x.status === "discrepancy")!;
    expect(f).toBeDefined();
    expect(f.severity).toBe("critical");
    expect(r.coverage.missing).toEqual(["CERT_ORIGIN"]);
    expect(r.coverage.complete).toBe(false);
    expect(r.coverage.required.find((x) => x.docType === "CERT_ORIGIN")!.present).toBe(false);
    expect(r.finalLine).not.toMatch(/открытых расхождений нет/);
  });
  it("rule 17 is excluded with a pointer to rule 02 (no duplicate signal)", () => {
    expect(byRule(r, "17")[0].status).toBe("not_applicable");
    expect(disc(r)).toHaveLength(1);
  });
});

describe("acceptance 06 — certificate requirement and file removed", () => {
  it("via edited LC: excluded with the LC version named", () => {
    const terms = referenceTerms();
    terms.requiredDocuments = terms.requiredDocuments.filter((d) => d.docType !== "CERT_ORIGIN");
    const r = runChecks(referenceCheckInput({ terms, documents: removeDoc(referenceDocs(), "CERT_ORIGIN") }));
    expect(open(r)).toEqual([]);
    const f = r.findings.find((x) => x.key === "02:CERT_ORIGIN")!;
    expect(f.status).toBe("not_applicable");
    expect(String(f.details.reason)).toContain("LC-2026-001");
    expect(byRule(r, "17")[0].status).toBe("not_applicable");
    expect(r.coverage.complete).toBe(true);
  });
  it("via accepted amendment: reason names the amendment", () => {
    const am = makeAmendment({ number: 1, status: "accepted", changes: { removeRequiredDocumentIds: ["rd4"] } });
    const r = runChecks(referenceCheckInput({ amendments: [am], documents: removeDoc(referenceDocs(), "CERT_ORIGIN") }));
    expect(open(r)).toEqual([]);
    const f = r.findings.find((x) => x.key === "02:CERT_ORIGIN")!;
    expect(f.status).toBe("not_applicable");
    expect(String(f.details.reason)).toContain("№1");
  });
});

describe("acceptance 07 — shipment on the boundary and one day late", () => {
  it("20.11 is allowed", () => {
    const docs = setFact(referenceDocs(), "CMR", "shipment_date", "2026-11-20", { rawText: "20.11.2026" });
    const r = runChecks(referenceCheckInput({ documents: docs }));
    expect(byRule(r, "14")[0].status).toBe("ok");
    expect(open(r)).toEqual([]);
  });
  it("21.11 → late shipment warning", () => {
    const docs = setFact(referenceDocs(), "CMR", "shipment_date", "2026-11-21", { rawText: "21.11.2026" });
    const r = runChecks(referenceCheckInput({ documents: docs, deal: { ...referenceCheckInput().deal, plannedPresentationDate: "2026-11-23" } }));
    const f = byRule(r, "14")[0];
    expect(f.status).toBe("discrepancy");
    expect(f.severity).toBe("critical");
    expect(f.details.difference).toBe(1);
    expect(f.title).toMatch(/Просрочка отгрузки/);
  });
});

describe("acceptance 08 — unreadable digit in the price", () => {
  const docs = setFact(referenceDocs(), "INVOICE", "item.unit_price", null, { itemKey: "1", rawText: "5.?0", status: "unreadable" });
  const r = runChecks(referenceCheckInput({ documents: docs }));
  it("rule 07 needs review, no final difference", () => {
    const f = byRule(r, "07")[0];
    expect(f.status).toBe("needs_review");
    expect(f.details.difference).toBeUndefined();
    expect(f.title).toBe("Нужна сверка поля");
    expect(disc(r)).toEqual([]);
    expect(r.coverage.complete).toBe(false);
  });
  it("after the human confirms 5.00 the result is recomputed", () => {
    const fixed = setFact(docs, "INVOICE", "item.unit_price", 5, { itemKey: "1", rawText: "5.00", status: "confirmed" });
    expect(open(runChecks(referenceCheckInput({ documents: fixed })))).toEqual([]);
  });
});

describe("acceptance 09 — amendment with a new shipment date", () => {
  const docs = setFact(referenceDocs(), "CMR", "shipment_date", "2026-11-21", { rawText: "21.11.2026" });
  const pending = makeAmendment({ number: 1, status: "pending", text: "LATEST SHIPMENT DATE AMENDED TO 25.11.2026", changes: { latestShipmentDate: "2026-11-25" } });
  it("pending → date conclusion blocked", () => {
    const r = runChecks(referenceCheckInput({ documents: docs, amendments: [pending] }));
    const f14 = byRule(r, "14")[0];
    expect(f14.status).toBe("needs_review");
    expect(f14.title).toBe("Заблокировано до подтверждения изменения №1");
    expect(byRule(r, "15")[0].status).toBe("needs_review");
    expect(byRule(r, "01")[0].status).toBe("needs_review");
    expect(disc(r)).toEqual([]);
    expect(r.coverage.complete).toBe(false);
  });
  it("accepted → recomputed with the new date", () => {
    const r = runChecks(referenceCheckInput({ documents: docs, amendments: [{ ...pending, status: "accepted" }] }));
    expect(byRule(r, "14")[0].status).toBe("ok");
    expect(byRule(r, "01")[0].status).toBe("ok");
    expect(open(r)).toEqual([]);
  });
  it("rejected → old date applies, late shipment", () => {
    const r = runChecks(referenceCheckInput({ documents: docs, amendments: [{ ...pending, status: "rejected" }] }));
    expect(byRule(r, "14")[0].status).toBe("discrepancy");
  });
});

describe("acceptance 10 — PL v2 closes the finding", () => {
  it("diffRuns closes rule 10 and opens nothing", () => {
    const run1 = runChecks(referenceCheckInput({ documents: scenarioPL99() }));
    const run2 = runChecks(referenceCheckInput({ documents: replaceDoc(scenarioPL99(), plV2()) }));
    const diff = diffRuns(run1.findings, run2.findings);
    expect(diff.closed.map((f) => f.key)).toEqual(["10:PACKING_LIST:pl-01"]);
    expect(diff.opened).toEqual([]);
    expect(diff.unchanged).toEqual([]);
    expect(open(run2)).toEqual([]);
    const v = run2.findings.find((f) => f.key === "18:PACKING_LIST:pl-01:version")!;
    expect(v.status).toBe("ok");
    expect(v.title).toMatch(/v1→v2/);
  });
});

describe("acceptance 13 — fees per document", () => {
  it("two findings on one PL count as one document", () => {
    let docs = scenarioPL99();
    docs = setFact(docs, "PACKING_LIST", "net_weight", 22000, { unit: "kg" });
    const r = runChecks(referenceCheckInput({ documents: docs }));
    expect(disc(r).map((f) => f.ruleCode).sort()).toEqual(["10", "11"]);
    const n = discrepantDocumentCount(r.findings);
    expect(n).toBe(1);
    const kdb = estimateBankFees({ bank: "KDB", role: "nominated", lcAmount: 500000, currency: "USD", discrepantDocuments: n });
    const fee = kdb.find((e) => e.tariffItem === "KDB 9.2.10")!;
    expect(fee.amountUzs).toBe(1_320_000);
    expect(fee.conditional).toBe(false);
  });
  it("two documents → 2 640 000 UZS; unknown role → conditional", () => {
    expect(estimateBankFees({ bank: "KDB", role: "nominated", lcAmount: 500000, currency: "USD", discrepantDocuments: 2 })[0].amountUzs).toBe(2_640_000);
    const unk = estimateBankFees({ bank: "KDB", role: "unknown", lcAmount: 500000, currency: "USD", discrepantDocuments: 1 });
    expect(unk.find((e) => e.tariffItem === "KDB 9.2.10")!.conditional).toBe(true);
  });
  it("informational KDB lines and Trustbank export check", () => {
    const kdb = estimateBankFees({ bank: "KDB", role: "nominated", lcAmount: 500000, currency: "USD", discrepantDocuments: 0 });
    expect(kdb.find((e) => e.tariffItem === "KDB 9.2.1")!.amountUzs).toBe(1_760_000);
    expect(kdb.find((e) => e.tariffItem === "KDB 9.2.1")!.amountUsd).toBe(150);
    expect(kdb.find((e) => e.tariffItem === "KDB 9.2.3")!.amountUsd).toBe(500);
    const tb = estimateBankFees({ bank: "TRUSTBANK", role: "nominated", lcAmount: 500000, currency: "USD", discrepantDocuments: 1 });
    expect(tb).toHaveLength(1);
    expect(tb[0].tariffItem).toBe("Trustbank 2.2.3");
    expect(tb[0].amountUsd).toBe(750);
    expect(estimateBankFees({ bank: "TRUSTBANK", role: "nominated", lcAmount: 20000, currency: "USD", discrepantDocuments: 0 })[0].amountUsd).toBe(100);
    const other = estimateBankFees({ bank: "OTHER", role: "unknown", lcAmount: 500000, currency: "USD", discrepantDocuments: 1 });
    expect(other[0].conditional).toBe(true);
  });
});

describe("acceptance 14 — same loan in both variants, no bridge", () => {
  it("extra interest is zero", () => {
    const res = computeDelayScenario({
      currency: "USD",
      openingBalance: 100000,
      expectedReceipt: 500000,
      delayDays: 30,
      loanToRepay: 0,
      loanRatePct: 12,
      loanExtensionAllowed: true,
      payments: [{ label: "Зарплаты", day: 5, amount: 45000 }],
      bridgeRatePct: 18,
      basis: 365,
      extraCosts: [],
    });
    expect(res.loanExtraInterest).toBe(0);
    expect(res.bridgeLoan).toBeNull();
    expect(res.totalExtraCost).toBe(0);
  });
});

describe("CF-1 — explicit 'missing' rows for optional fields do not block the clean result", () => {
  // what an AI read stored before the fix: fields the document simply does not print, as status "missing"
  const withMissingRows = (docs: ReturnType<typeof referenceDocs>) => {
    let out = setFact(docs, "CERT_ORIGIN", "net_weight", null, { status: "missing", rawText: null, source: "ai" });
    out = setFact(out, "CERT_ORIGIN", "lc_number_ref", null, { status: "missing", rawText: null, source: "ai" });
    out = setFact(out, "INVOICE", "discount_amount", null, { status: "missing", rawText: null, source: "ai" });
    out = setFact(out, "INVOICE", "charges_amount", null, { status: "missing", rawText: null, source: "ai" });
    out = setFact(out, "CMR", "stamp_present", null, { status: "missing", rawText: null, source: "ai" });
    return out;
  };

  it("sample set with PL v1: only the rule 10 discrepancy, nothing to review", () => {
    const r = runChecks(referenceCheckInput({ documents: withMissingRows(scenarioPL99()) }));
    expect(disc(r).map((f) => f.key)).toEqual(["10:PACKING_LIST:pl-01"]);
    expect(r.summary.needs_review).toBe(0);
  });

  it("after PL v2 the sample set is clean", () => {
    const r = runChecks(referenceCheckInput({ documents: withMissingRows(replaceDoc(scenarioPL99(), plV2())) }));
    expect(open(r)).toEqual([]);
    expect(r.finalLine).toMatch(/открытых расхождений нет/);
  });

  it("a 'missing' row still counts when the LC requires the reference", () => {
    const docs = setFact(referenceDocs(), "INVOICE", "lc_number_ref", null, { status: "missing", rawText: null, source: "ai" });
    const r = runChecks(referenceCheckInput({ documents: docs }));
    expect(byRule(r, "04").some((f) => f.status === "needs_review" || f.status === "discrepancy")).toBe(true);
  });
});
