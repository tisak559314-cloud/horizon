import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { CheckResult, Finding, LcTerms } from "@/lib/types";
import { buildDraft, chatStream, draftToFacts, extractLcTerms, summarizeFindings } from "@/lib/ai";

const SAMPLES = path.resolve(__dirname, "../../../../samples");

async function lcTerms(): Promise<LcTerms> {
  const name = "LC-2026-001.pdf";
  const r = await extractLcTerms({ buffer: fs.readFileSync(path.join(SAMPLES, name)), mimeType: "application/pdf", filename: name }, "ru");
  return r.terms;
}

describe("buildDraft", () => {
  it("PACKING_LIST: 1 000 × 100 = 100 000 computed in code, goods copied verbatim from the LC", async () => {
    const terms = await lcTerms();
    const d = await buildDraft({
      docType: "PACKING_LIST",
      terms,
      input: { docNumber: "PL-02", docDate: "2026-11-19", invoiceNumber: "INV-045", packages: [{ cartons: 1000, pcsPerCarton: 100, netWeightKg: 20000, grossWeightKg: 21000 }] },
      lang: "ru",
    });
    expect(d.generatedBy).toBe("rules");
    expect(d.title).toBe("PACKING LIST");
    expect(d.number).toBe("PL-02");
    expect(d.lines).toHaveLength(1);
    expect(d.lines[0]).toMatchObject({ description: "100% COTTON T-SHIRTS", cartons: 1000, pcsPerCarton: 100, quantity: 100000, unit: "PCS" });
    expect(d.header).toContainEqual({ label: "Description of goods", value: terms.goodsDescription });
    expect(d.header).toContainEqual({ label: "Invoice No.", value: "INV-045" });
    expect(d.totals).toContainEqual({ label: "Total quantity", value: "100 000 PCS" });
    expect(d.totals).toContainEqual({ label: "Total packages", value: "1 000 CTN" });
    expect(d.totals).toContainEqual({ label: "Total gross weight", value: "21 000.00 KG" });
    expect(d.notes.some((n) => n.includes("100% COTTON T-SHIRTS"))).toBe(true);
  });

  it("PACKING_LIST with 99 per carton: computes 99 000 and flags the mismatch without changing it", async () => {
    const terms = await lcTerms();
    const d = await buildDraft({ docType: "PACKING_LIST", terms, input: { quantity: 100000, packages: [{ cartons: 1000, pcsPerCarton: 99 }] }, lang: "ru" });
    expect(d.lines[0].quantity).toBe(99000);
    expect(d.totals).toContainEqual({ label: "Total quantity", value: "99 000 PCS" });
    expect(d.notes.some((n) => n.includes("99 000") && n.includes("100 000"))).toBe(true);
  });

  it("INVOICE: quantity × unit price with decimal arithmetic", async () => {
    const terms = await lcTerms();
    const d = await buildDraft({ docType: "INVOICE", terms, input: { docNumber: "INV-046", packages: [{ cartons: 1000, pcsPerCarton: 100 }] }, lang: "en" });
    expect(d.lines[0]).toMatchObject({ description: "100% COTTON T-SHIRTS", quantity: 100000, unitPrice: 5, amount: 500000 });
    expect(d.totals).toContainEqual({ label: "Total amount", value: "USD 500 000.00" });
    expect(d.header.find((h) => h.label === "Seller / Exporter")?.value).toContain("Azam Textile LLC");
    expect(d.header.find((h) => h.label === "Documentary credit No.")?.value).toBe("LC-2026-001");
    // LC-2026-001 does not ask for an origin statement on the invoice
    expect(d.statements).toEqual([]);
    const odd = await buildDraft({ docType: "INVOICE", terms, input: { quantity: 3, unitPrice: 0.1 }, lang: "en" });
    expect(odd.lines[0].amount).toBe(0.3);
  });

  it("COVER_LETTER lists the 46A documents with originals; CMR instructions carry LC statements", async () => {
    const terms = await lcTerms();
    const cover = await buildDraft({ docType: "COVER_LETTER", terms, input: { invoiceNumber: "INV-045", quantity: 100000 }, lang: "ru" });
    expect(cover.lines).toHaveLength(4);
    expect(cover.lines[0]).toMatchObject({ quantity: 3, unit: "ORIGINAL(S)" });
    expect(cover.header).toContainEqual({ label: "To", value: "KDB Bank Uzbekistan, Tashkent" });
    expect(cover.header).toContainEqual({ label: "Amount drawn", value: "USD 500 000.00" });
    const cmr = await buildDraft({ docType: "CMR_INSTRUCTIONS", terms, input: { shipmentDate: "2026-11-18", packages: [{ cartons: 1000, pcsPerCarton: 100, grossWeightKg: 21000 }] }, lang: "ru" });
    expect(cmr.statements.join(" ")).toContain("CONSIGNEE (BOX 2) MUST READ: BERLIN FASHION GMBH");
    expect(cmr.statements.join(" ")).toContain("SIGNED AND STAMPED BY THE CARRIER");
    const co = await buildDraft({ docType: "CERT_ORIGIN_APPLICATION", terms, input: { invoiceNumber: "INV-045" }, lang: "ru" });
    expect(co.statements.join(" ")).toContain("INVOICE NUMBER INV-045");
    expect(co.header).toContainEqual({ label: "Country of origin", value: "UZBEKISTAN" });
  });
});

describe("draftToFacts", () => {
  it("round-trips a packing list draft into confirmed generated facts", async () => {
    const terms = await lcTerms();
    const d = await buildDraft({
      docType: "PACKING_LIST",
      terms,
      input: { docNumber: "PL-02", docDate: "2026-11-19", invoiceNumber: "INV-045", packages: [{ cartons: 1000, pcsPerCarton: 100, netWeightKg: 20000, grossWeightKg: 21000 }] },
      lang: "ru",
    });
    const r = draftToFacts(d, terms);
    expect(r.docType).toBe("PACKING_LIST");
    expect(r.label).toBe("PL-02");
    const get = (field: string, itemKey: string | null = null) => r.facts.find((f) => f.field === field && f.itemKey === itemKey)?.value;
    expect(get("doc_number")).toBe("PL-02");
    expect(get("doc_date")).toBe("2026-11-19");
    expect(get("invoice_number_ref")).toBe("INV-045");
    expect(get("seller_name")).toBe("Azam Textile LLC");
    expect(get("buyer_name")).toBe("Berlin Fashion GmbH");
    expect(get("goods_description")).toBe("100% COTTON T-SHIRTS");
    expect(get("total_packages")).toBe(1000);
    expect(get("total_quantity")).toBe(100000);
    expect(get("net_weight")).toBe(20000);
    expect(get("gross_weight")).toBe(21000);
    expect(get("item.cartons", "1")).toBe(1000);
    expect(get("item.pcs_per_carton", "1")).toBe(100);
    expect(get("item.quantity", "1")).toBe(100000);
    expect(r.facts.every((f) => f.source === "generated" && f.status === "confirmed")).toBe(true);
  });

  it("maps invoice drafts and gives a fallback label", async () => {
    const terms = await lcTerms();
    const d = await buildDraft({ docType: "INVOICE", terms, input: { quantity: 100000 }, lang: "ru" });
    const r = draftToFacts(d, terms);
    expect(r.docType).toBe("INVOICE");
    expect(r.label).toBe("INV-DRAFT");
    expect(r.facts.find((f) => f.field === "total_amount")).toMatchObject({ value: 500000, unit: "USD" });
    expect(r.facts.find((f) => f.field === "lc_number_ref")?.value).toBe("LC-2026-001");
    expect(r.facts.find((f) => f.field === "currency")?.value).toBe("USD");
  });

  it("cover letter with an amount also carries the currency (rule 06 must not ask to review it)", async () => {
    const terms = await lcTerms();
    const d = await buildDraft({ docType: "COVER_LETTER", terms, input: { invoiceNumber: "INV-045", quantity: 100000 }, lang: "ru" });
    const r = draftToFacts(d, terms);
    expect(r.facts.some((f) => f.field === "total_amount")).toBe(true);
    expect(r.facts.find((f) => f.field === "currency")?.value).toBe("USD");
  });
});

function finding(p: Partial<Finding> & Pick<Finding, "ruleCode" | "status" | "title">): Finding {
  return {
    id: `f-${p.ruleCode}`,
    key: `${p.ruleCode}:x`,
    ruleVersion: `${p.ruleCode}@1.0`,
    severity: p.status === "discrepancy" ? "major" : "info",
    message: p.message ?? p.title,
    action: p.action ?? null,
    responsible: null,
    requirementQuote: null,
    details: {},
    refs: [],
    affectedDocumentVersionIds: [],
    ...p,
  } as Finding;
}

function result(findings: Finding[], missing: CheckResult["coverage"]["missing"] = []): CheckResult {
  const count = (s: Finding["status"]) => findings.filter((f) => f.status === s).length;
  return {
    findings,
    coverage: { required: [], missing, notCovered: [], manualChecks: ["Проверьте число оригиналов"], complete: missing.length === 0 },
    summary: { ok: count("ok"), discrepancy: count("discrepancy"), needs_review: count("needs_review"), not_applicable: count("not_applicable") },
    finalLine: "",
  };
}

describe("summarizeFindings (rules fallback)", () => {
  it("fix_needed when there is a discrepancy", async () => {
    const r = result([
      finding({ ruleCode: "07", status: "ok", title: "Цена × количество = сумма" }),
      finding({ ruleCode: "10", status: "discrepancy", title: "Разница в 1 000 шт.", message: "1 000 × 99 = 99 000, а в итоге 100 000", action: "Запросите у склада ведомость комплектации" }),
    ]);
    const s = await summarizeFindings({ result: r, terms: null, lang: "ru" });
    expect(s.verdict).toBe("fix_needed");
    expect(s.generatedBy).toBe("rules");
    expect(s.model).toBeNull();
    expect(s.pros).toContain("Цена × количество = сумма");
    expect(s.cons.some((c) => c.includes("Разница в 1 000 шт."))).toBe(true);
    expect(s.recommendations).toContain("Запросите у склада ведомость комплектации");
    expect(s.recommendations[s.recommendations.length - 1]).toMatch(/банк/);
  });

  it("lists a repeated ok title once in pros", async () => {
    const same = (n: string) => finding({ ruleCode: "05", status: "ok", title: "Описание товара соответствует LC", id: `f-05-${n}`, key: `05:${n}` });
    const s = await summarizeFindings({ result: result([same("a"), same("b"), same("c")]), terms: null, lang: "ru" });
    expect(s.pros.filter((p) => p === "Описание товара соответствует LC")).toHaveLength(1);
  });

  it("blocked when documents are missing or an amendment is pending", async () => {
    const s1 = await summarizeFindings({ result: result([finding({ ruleCode: "02", status: "discrepancy", title: "Нет CMR" })], ["CMR"]), terms: null, lang: "en" });
    expect(s1.verdict).toBe("blocked");
    expect(s1.headline).toMatch(/CMR/);
    const s2 = await summarizeFindings({ result: result([finding({ ruleCode: "01", status: "needs_review", title: "Изменение не принято" })]), terms: null, lang: "uz" });
    expect(s2.verdict).toBe("blocked");
  });

  it("ready when every finding is ok / not applicable", async () => {
    const s = await summarizeFindings({
      result: result([finding({ ruleCode: "10", status: "ok", title: "Упаковка сходится" }), finding({ ruleCode: "17", status: "not_applicable", title: "—" })]),
      terms: null,
      lang: "ru",
    });
    expect(s.verdict).toBe("ready");
    expect(s.cons).toEqual([]);
    expect(s.headline).not.toMatch(/оплат/i);
  });
});

describe("chatStream (mock)", () => {
  it("streams a deterministic answer from the deal context", async () => {
    const context = [
      "Сделка: LC-2026-001 · Berlin Fashion GmbH",
      "Открытые замечания:",
      "- Правило 10 · PL-01 v1 · Расхождение: 1 000 × 99 = 99 000, в итоге 100 000",
      "Ближайший срок: последняя дата отгрузки 20.11.2026 (осталось 10 дней)",
    ].join("\n");
    const stream = chatStream({ context, messages: [{ role: "user", content: "Какие расхождения?" }], lang: "ru" });
    const text = await new Response(stream).text();
    expect(text).toMatch(/Демо-режим/);
    expect(text).toContain("Правило 10");
    expect(text).toContain("20.11.2026");
    expect(text).toMatch(/принимает банк/);
  });
});
