/** Rule-level tests for examples in the rules catalog (spec p.13–14). */
import { describe, expect, it } from "vitest";
import { runChecks } from "@/lib/engine";
import { makeAmendment, referenceCheckInput, referenceDocs, referenceTerms, setFact } from "@/lib/fixtures/lc2026001";
import type { CheckResult } from "@/lib/types";

const byRule = (r: CheckResult, code: string) => r.findings.filter((f) => f.ruleCode === code);
const disc = (r: CheckResult) => r.findings.filter((f) => f.status === "discrepancy");

describe("rule 03 — parties", () => {
  it("GmbН with a Cyrillic Н needs review", () => {
    const docs = setFact(referenceDocs(), "INVOICE", "buyer_name", "Berlin Fashion GmbН");
    const f = byRule(runChecks(referenceCheckInput({ documents: docs })), "03")[0];
    expect(f.status).toBe("needs_review");
    expect(f.message).toMatch(/кирилл/);
  });
  it("different seller → discrepancy", () => {
    const docs = setFact(referenceDocs(), "INVOICE", "seller_name", "Silk Textile LLC");
    expect(byRule(runChecks(referenceCheckInput({ documents: docs })), "03")[0].status).toBe("discrepancy");
  });
});

describe("rule 04 — numbers", () => {
  it("INV-054 on the certificate vs INV-045", () => {
    const docs = setFact(referenceDocs(), "CERT_ORIGIN", "invoice_number_ref", "INV-054");
    const r = runChecks(referenceCheckInput({ documents: docs }));
    expect(disc(r)).toHaveLength(1);
    const f = disc(r)[0];
    expect(f.ruleCode).toBe("04");
    expect(f.details.expected).toBe("INV-045");
    expect(f.details.actual).toBe("INV-054");
    expect(f.refs).toHaveLength(2);
  });
  it("leading zeros matter", () => {
    const docs = setFact(referenceDocs(), "PACKING_LIST", "invoice_number_ref", "INV-0045");
    expect(disc(runChecks(referenceCheckInput({ documents: docs })))[0].ruleCode).toBe("04");
  });
});

describe("rule 05 — goods", () => {
  it("90/10 blend conflicts with 100% cotton", () => {
    const docs = setFact(referenceDocs(), "INVOICE", "goods_description", "T-shirts 90/10 cotton/polyester");
    const f = byRule(runChecks(referenceCheckInput({ documents: docs })), "05").find((x) => x.key.startsWith("05:INVOICE"))!;
    expect(f.status).toBe("discrepancy");
  });
  it("weak overlap needs review", () => {
    const docs = setFact(referenceDocs(), "INVOICE", "goods_description", "Cotton garments");
    const f = byRule(runChecks(referenceCheckInput({ documents: docs })), "05").find((x) => x.key.startsWith("05:INVOICE"))!;
    expect(f.status).toBe("needs_review");
  });
});

describe("rule 06 — currency", () => {
  it("EUR vs USD → discrepancy, no conversion", () => {
    const docs = setFact(referenceDocs(), "INVOICE", "currency", "EUR");
    const r = runChecks(referenceCheckInput({ documents: docs }));
    expect(byRule(r, "06")[0].status).toBe("discrepancy");
    expect(byRule(r, "08")[0].status).toBe("not_applicable");
  });
  it("bare $ → needs review", () => {
    const docs = setFact(referenceDocs(), "INVOICE", "currency", "$");
    expect(byRule(runChecks(referenceCheckInput({ documents: docs })), "06")[0].status).toBe("needs_review");
  });
});

describe("rule 07 — value", () => {
  it("50 000 × 5 = 250 000 vs total 245 000 → unexplained difference", () => {
    let docs = referenceDocs();
    docs = setFact(docs, "INVOICE", "item.quantity", 50000, { itemKey: "1" });
    docs = setFact(docs, "INVOICE", "item.amount", 250000, { itemKey: "1" });
    docs = setFact(docs, "INVOICE", "total_amount", 245000);
    const f = byRule(runChecks(referenceCheckInput({ documents: docs })), "07")[0];
    expect(f.status).toBe("discrepancy");
    expect(f.details.computed).toBe(250000);
    expect(f.details.difference).toBe(-5000);
  });
  it("difference explained by a discount → ok", () => {
    let docs = setFact(referenceDocs(), "INVOICE", "total_amount", 495000);
    docs = setFact(docs, "INVOICE", "discount_amount", 5000);
    expect(byRule(runChecks(referenceCheckInput({ documents: docs })), "07")[0].status).toBe("ok");
  });
});

describe("rule 08 — limit", () => {
  it("$450 000 with $80 000 already drawn → over the limit", () => {
    const terms = { ...referenceTerms(), previouslyDrawnAmount: 80000 };
    let docs = setFact(referenceDocs(), "INVOICE", "total_amount", 450000);
    docs = setFact(docs, "INVOICE", "item.amount", 450000, { itemKey: "1" });
    const f = byRule(runChecks(referenceCheckInput({ terms, documents: docs })), "08")[0];
    expect(f.status).toBe("discrepancy");
    expect(f.details.difference).toBe(30000);
  });
});

describe("rule 09 — tolerances", () => {
  it("99 000 stated with exact quantity → discrepancy, no 5% tolerance for PCS", () => {
    let docs = setFact(referenceDocs(), "INVOICE", "total_quantity", 99000);
    docs = setFact(docs, "INVOICE", "item.quantity", 99000, { itemKey: "1" });
    docs = setFact(docs, "INVOICE", "item.amount", 495000, { itemKey: "1" });
    docs = setFact(docs, "INVOICE", "total_amount", 495000);
    const terms = { ...referenceTerms(), quantityQualifier: null };
    const f = byRule(runChecks(referenceCheckInput({ terms, documents: docs })), "09").find((x) => x.key.startsWith("09:INVOICE"))!;
    expect(f.status).toBe("discrepancy");
  });
  it("'about' gives ±10%", () => {
    let docs = setFact(referenceDocs(), "INVOICE", "total_quantity", 95000);
    docs = setFact(docs, "INVOICE", "item.quantity", 95000, { itemKey: "1" });
    docs = setFact(docs, "INVOICE", "item.amount", 475000, { itemKey: "1" });
    docs = setFact(docs, "INVOICE", "total_amount", 475000);
    const terms = { ...referenceTerms(), quantityQualifier: "about" as const };
    const f = byRule(runChecks(referenceCheckInput({ terms, documents: docs })), "09").find((x) => x.key.startsWith("09:INVOICE"))!;
    expect(f.status).toBe("ok");
  });
});

describe("rule 13 — route", () => {
  it("delivery to Hamburg is a discrepancy; buyer address is not proof", () => {
    const docs = setFact(referenceDocs(), "CMR", "place_of_delivery", "Hamburg, Germany");
    expect(byRule(runChecks(referenceCheckInput({ documents: docs })), "13")[0].status).toBe("discrepancy");
  });
});

describe("rule 15 — presentation", () => {
  it("planned presentation 30.11 is late", () => {
    const base = referenceCheckInput();
    const f = byRule(runChecks({ ...base, deal: { ...base.deal, plannedPresentationDate: "2026-11-30" } }), "15")[0];
    expect(f.status).toBe("discrepancy");
    expect(f.details.lastPresentationDate).toBe("2026-11-28");
  });
  it("CF-5: late finding counts from the legal last day and does not advise an earlier day", () => {
    const base = referenceCheckInput();
    const f = byRule(runChecks({ ...base, today: "2026-12-19", deal: { ...base.deal, plannedPresentationDate: null } }), "15")[0];
    expect(f.status).toBe("discrepancy");
    expect(f.details.difference).toBe(21); // 28.11 → 19.12
    expect(f.title).toBe("Подача позже срока на 21 дн.");
    expect(f.message).toContain("Последний день подачи — сб 28.11.2026");
    expect(f.message).not.toMatch(/подать до/);
  });
  it("without planned date uses today", () => {
    const base = referenceCheckInput();
    const f = byRule(runChecks({ ...base, today: "2026-11-25", deal: { ...base.deal, plannedPresentationDate: null } }), "15")[0];
    expect(f.status).toBe("ok");
    expect(f.details.recommendedPresentationDate).toBe("2026-11-27");
  });
});

describe("rule 16 — authentication", () => {
  it("CMR without carrier mark → discrepancy; unknown → needs review", () => {
    expect(byRule(runChecks(referenceCheckInput({ documents: setFact(referenceDocs(), "CMR", "carrier_mark_present", false) })), "16").find((f) => f.key.startsWith("16:CMR"))!.status).toBe("discrepancy");
    expect(
      byRule(runChecks(referenceCheckInput({ documents: setFact(referenceDocs(), "CMR", "carrier_mark_present", null, { status: "unreadable" }) })), "16").find((f) => f.key.startsWith("16:CMR"))!.status,
    ).toBe("needs_review");
  });
});

describe("rule 17 — origin", () => {
  it("origin China → discrepancy; issuer differs → discrepancy", () => {
    expect(byRule(runChecks(referenceCheckInput({ documents: setFact(referenceDocs(), "CERT_ORIGIN", "origin_country", "China") })), "17")[0].status).toBe("discrepancy");
    expect(byRule(runChecks(referenceCheckInput({ documents: setFact(referenceDocs(), "CERT_ORIGIN", "issuer_name", "Azam Textile LLC") })), "17")[0].status).toBe("discrepancy");
  });
  it("CCI abbreviation matches the full issuer name", () => {
    const docs = setFact(referenceDocs(), "CERT_ORIGIN", "issuer_name", "CCI of Uzbekistan");
    expect(byRule(runChecks(referenceCheckInput({ documents: docs })), "17")[0].status).toBe("ok");
  });
});

describe("rule 18 — corrections", () => {
  it("unauthenticated correction → discrepancy", () => {
    const docs = setFact(referenceDocs(), "PACKING_LIST", "corrections_present", true);
    const f = byRule(runChecks(referenceCheckInput({ documents: docs })), "18")[0];
    expect(f.status).toBe("discrepancy");
  });
});

describe("engine-wide behaviour", () => {
  it("no LC terms → every LC-dependent rule needs review", () => {
    const r = runChecks(referenceCheckInput({ terms: null }));
    expect(byRule(r, "01")[0].status).toBe("needs_review");
    expect(byRule(r, "14")[0].details.reason).toBe("no_lc_terms");
    expect(r.coverage.complete).toBe(false);
    expect(byRule(r, "10")[0].status).toBe("ok");
  });
  it("extracted (unconfirmed) facts are usable but flagged", () => {
    const docs = setFact(referenceDocs(), "PACKING_LIST", "total_quantity", 100000, { status: "extracted", unit: "PCS" });
    const r = runChecks(referenceCheckInput({ documents: docs }));
    expect(byRule(r, "10")[0].status).toBe("ok");
    expect(byRule(r, "10")[0].details.unconfirmed).toBe(true);
  });
  it("unconfirmed LC is flagged on rule 01", () => {
    const r = runChecks(referenceCheckInput({ lcConfirmed: false }));
    expect(byRule(r, "01")[0].details.unconfirmed).toBe(true);
    expect(r.coverage.manualChecks[0]).toMatch(/Подтвердите/);
  });
  it("pending amendment on documents blocks rule 02 only", () => {
    const am = makeAmendment({ number: 2, status: "pending", changes: { removeRequiredDocumentIds: ["rd4"] } });
    const r = runChecks(referenceCheckInput({ amendments: [am] }));
    expect(byRule(r, "02")[0].status).toBe("needs_review");
    expect(byRule(r, "02")[0].title).toBe("Заблокировано до подтверждения изменения №2");
    expect(byRule(r, "14")[0].status).toBe("ok");
  });
  it("speaks uz (Latin) and en", () => {
    const uz = runChecks(referenceCheckInput({ lang: "uz" }));
    expect(uz.finalLine).toMatch(/Yakuniy qarorni bank qabul qiladi/);
    expect(uz.finalLine).not.toMatch(/[Ѐ-ӿ]/);
    for (const f of uz.findings) expect(f.title + f.message).not.toMatch(/[Ѐ-ӿ]/);
    const en = runChecks(referenceCheckInput({ lang: "en" }));
    expect(en.finalLine).toMatch(/final decision rests with the bank/);
  });
});

describe("final line wording (D8)", () => {
  it("leads with the counts and one instruction", async () => {
    const { finalLine } = await import("../messages");
    expect(finalLine("ru", { discrepancy: 1, needs_review: 0, missing: 0 })).toBe("Расхождений: 1 — устраните до подачи в банк. Окончательное решение принимает банк.");
    expect(finalLine("ru", { discrepancy: 1, needs_review: 2, missing: 1 })).toBe(
      "Расхождений: 1, требуют проверки: 2, не хватает документов: 1 — устраните до подачи в банк. Окончательное решение принимает банк.",
    );
    expect(finalLine("en", { discrepancy: 0, needs_review: 1, missing: 0 })).toBe("Need review: 1 — resolve before presenting to the bank. The final decision rests with the bank.");
    expect(finalLine("uz", { discrepancy: 2, needs_review: 0, missing: 0 })).toMatch(/^Nomuvofiqliklar: 2 — /);
  });
});
