import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { ExtractedFact, FieldKey } from "@/lib/types";
import {
  aiStatus, classifyDocument, extractAmendment, extractDocumentFacts, extractLcTerms, extractText, guessDocType, suggestRoadmapTasks,
  type FileInput,
} from "@/lib/ai";
import { itemsToLines } from "@/lib/ai/text";
import { makeFact } from "@/lib/ai/util";
import { mapRequiredDocType, parseLcText } from "@/lib/ai/heuristics";

const SAMPLES = path.resolve(__dirname, "../../../../samples");
const load = (name: string): FileInput => ({ buffer: fs.readFileSync(path.join(SAMPLES, name)), mimeType: "application/pdf", filename: name });

function fact(facts: ExtractedFact[], field: FieldKey, itemKey: string | null = null): ExtractedFact {
  const f = facts.find((x) => x.field === field && x.itemKey === itemKey);
  if (!f) throw new Error(`fact ${field}${itemKey ? "#" + itemKey : ""} not found`);
  return f;
}

describe("aiStatus", () => {
  it("is disabled in mock mode (vitest sets AI_MODE=mock)", () => {
    const s = aiStatus();
    expect(s.enabled).toBe(false);
    expect(s.reason).toMatch(/Демо-режим/);
    expect(s.model).toBe(process.env.ANTHROPIC_MODEL || "claude-opus-5-5");
  });
});

describe("guessDocType", () => {
  it("classifies every sample by its text", async () => {
    const expected: Record<string, string> = {
      "LC-2026-001.pdf": "LC",
      "LC-2026-001-AMD1.pdf": "LC_AMENDMENT",
      "INV-045.pdf": "INVOICE",
      "PL-01_v1.pdf": "PACKING_LIST",
      "PL-01_v2.pdf": "PACKING_LIST",
      "CMR-7781.pdf": "CMR",
      "CO-UZ-2026-0457.pdf": "CERT_ORIGIN",
    };
    for (const [file, type] of Object.entries(expected)) {
      const { pages } = await extractText(load(file));
      expect(guessDocType(file, pages.join("\n")), file).toBe(type);
      // the text alone (neutral file name) is enough
      expect(guessDocType("scan.pdf", pages.join("\n")), `${file} (no filename hint)`).toBe(type);
    }
  });

  it("handles short keyword texts", () => {
    expect(guessDocType("x.pdf", "MT700\n:20: ABC\n:40A: IRREVOCABLE")).toBe("LC");
    expect(guessDocType("x.pdf", "MT707 AMENDMENT\n:26E: 2")).toBe("LC_AMENDMENT");
    expect(guessDocType("x.pdf", "COMMERCIAL INVOICE\nInvoice No.: 1")).toBe("INVOICE");
    expect(guessDocType("x.pdf", "BILL OF LADING\nPort of loading: Poti")).toBe("BILL_OF_LADING");
    expect(guessDocType("x.pdf", "hello world")).toBe("OTHER");
  });

  it("classifyDocument falls back to the heuristic without AI", async () => {
    const { pages } = await extractText(load("CMR-7781.pdf"));
    expect(await classifyDocument(load("CMR-7781.pdf"), pages.join("\n"))).toBe("CMR");
  });
});

describe("extractText", () => {
  it("rebuilds lines with column gaps and keeps page numbers", async () => {
    const r = await extractText(load("PL-01_v1.pdf"));
    expect(r.pageCount).toBe(3);
    expect(r.hasTextLayer).toBe(true);
    expect(r.pages[2]).toContain("99 PCS / CTN");
    expect(r.pages[0]).toMatch(/Total quantity:\s+100 000 PCS/);
  });

  it("joins pdf.js items on one baseline", () => {
    const lines = itemsToLines([
      { str: "Label:", transform: [1, 0, 0, 9, 50, 700], width: 25, height: 9 },
      { str: "VALUE", transform: [1, 0, 0, 9, 175, 700], width: 30, height: 9 },
      { str: "next", transform: [1, 0, 0, 9, 50, 686], width: 18, height: 9 },
    ]);
    expect(lines).toEqual(["Label:   VALUE", "next"]);
  });

  it("reads plain text files and rejects unknown types", async () => {
    const r = await extractText({ buffer: Buffer.from("COMMERCIAL INVOICE\nInvoice No.: INV-1\nTotal amount: USD 10.00"), mimeType: "text/plain", filename: "a.txt" });
    expect(r.pages[0]).toContain("INV-1");
    await expect(extractText({ buffer: Buffer.from([1, 2, 3]), mimeType: "application/octet-stream", filename: "a.bin" })).rejects.toThrow();
  });
});

describe("LC text fallback (LC-2026-001.pdf)", () => {
  it("extracts the reference terms", async () => {
    const { terms, extractor, warnings } = await extractLcTerms(load("LC-2026-001.pdf"), "ru");
    expect(extractor).toBe("text");
    expect(warnings).toEqual([]);
    expect(terms.lcNumber).toBe("LC-2026-001");
    expect(terms.formOfCredit).toBe("IRREVOCABLE");
    expect(terms.issueDate).toBe("2026-11-02");
    expect(terms.applicableRules).toBe("UCP LATEST VERSION");
    expect(terms.issuingBank).toBe("Berliner Handelsbank AG, Berlin");
    expect(terms.advisingBank).toBe("KDB Bank Uzbekistan, Tashkent");
    expect(terms.nominatedBank).toBe("KDB Bank Uzbekistan, Tashkent");
    expect(terms.applicant).toEqual({ name: "Berlin Fashion GmbH", address: "Friedrichstrasse 100, 10117 Berlin, Germany", country: "Germany" });
    expect(terms.beneficiary.name).toBe("Azam Textile LLC");
    expect(terms.beneficiary.country).toBe("Uzbekistan");
    expect(terms.currency).toBe("USD");
    expect(terms.amount).toBe(500000);
    expect(terms.goodsDescription).toBe("100% COTTON T-SHIRTS");
    expect(terms.quantity).toBe(100000);
    expect(terms.quantityUnit).toBe("PCS");
    expect(terms.quantityQualifier).toBe("exact");
    expect(terms.unitPrice).toBe(5);
    expect(terms.incoterms).toBe("DAP BERLIN");
    expect(terms.partialShipments).toBe("prohibited");
    expect(terms.transhipment).toBe("prohibited");
    expect(terms.transportMode).toBe("road");
    expect(terms.placeOfReceipt).toBe("TASHKENT, UZBEKISTAN");
    expect(terms.placeOfDelivery).toBe("BERLIN, GERMANY");
    expect(terms.latestShipmentDate).toBe("2026-11-20");
    expect(terms.presentationPeriodDays).toBe(10);
    expect(terms.expiryDate).toBe("2026-12-04");
    expect(terms.expiryPlace).toBe("TASHKENT");
    expect(terms.paymentTerms).toBe("sight");
    expect(terms.exporterBankRole).toBe("nominated");
    expect(terms.sources.latestShipmentDate?.page).toBe(1);
    expect(terms.sources.latestShipmentDate?.quote).toContain("261120");
  });

  it("lists the 4 required documents with doc types and details", async () => {
    const { terms } = await extractLcTerms(load("LC-2026-001.pdf"), "ru");
    expect(terms.requiredDocuments.map((d) => d.docType)).toEqual(["INVOICE", "PACKING_LIST", "CMR", "CERT_ORIGIN"]);
    const [inv, pl, cmr, co] = terms.requiredDocuments;
    expect(inv).toMatchObject({ id: "rd1", originals: 3, mustBeSigned: true, mustReference: ["lc_number"], page: 2 });
    expect(pl.originals).toBe(2);
    expect(cmr).toMatchObject({ originals: 1, mustBeSigned: true });
    expect(cmr.description).toContain("CONSIGNED TO BERLIN FASHION GMBH");
    expect(co).toMatchObject({ issuer: "CHAMBER OF COMMERCE AND INDUSTRY OF UZBEKISTAN", mustReference: ["invoice_number"] });
    expect(terms.additionalConditions).toHaveLength(2);
    expect(terms.additionalConditions[1].kind).toBe("charges");
  });

  it("maps 46A wording by the earliest keyword", () => {
    expect(mapRequiredDocType("CERTIFICATE OF ORIGIN INDICATING INVOICE NUMBER")).toBe("CERT_ORIGIN");
    expect(mapRequiredDocType("SIGNED COMMERCIAL INVOICE CERTIFYING ORIGIN")).toBe("INVOICE");
    expect(mapRequiredDocType("FULL SET OF CLEAN ON BOARD BILLS OF LADING")).toBe("BILL_OF_LADING");
    expect(mapRequiredDocType("BENEFICIARY'S STATEMENT")).toBe("OTHER");
  });

  it("parses a free-text (labelled) LC", () => {
    const { terms } = parseLcText([
      "LETTER OF CREDIT\nLC No.:   ABC-77\nDate of issue:   05 JAN 2027\nExpiry date:   28 FEB 2027 IN TASHKENT\nLatest shipment date:   10 FEB 2027\nAmount:   EUR 12 500.00\nBeneficiary:   Foo LLC",
    ]);
    expect(terms.lcNumber).toBe("ABC-77");
    expect(terms.issueDate).toBe("2027-01-05");
    expect(terms.expiryDate).toBe("2027-02-28");
    expect(terms.latestShipmentDate).toBe("2027-02-10");
    expect(terms.currency).toBe("EUR");
    expect(terms.amount).toBe(12500);
    expect(terms.beneficiary.name).toBe("Foo LLC");
  });
});

describe("amendment text fallback (LC-2026-001-AMD1.pdf)", () => {
  it("extracts number, date and the latest shipment change", async () => {
    const { terms } = await extractLcTerms(load("LC-2026-001.pdf"), "ru");
    const a = await extractAmendment(load("LC-2026-001-AMD1.pdf"), terms, "ru");
    expect(a.extractor).toBe("text");
    expect(a.number).toBe(1);
    expect(a.date).toBe("2026-11-15");
    expect(a.changes).toEqual({ latestShipmentDate: "2026-11-25" });
    expect(a.text).toContain("EXTENDED TO 25 NOVEMBER 2026");
  });
});

describe("document facts text fallback", () => {
  it("INV-045", async () => {
    const r = await extractDocumentFacts("INVOICE", load("INV-045.pdf"), "ru");
    expect(r.extractor).toBe("text");
    expect(r.label).toBe("INV-045");
    expect(r.issuer).toBe("Azam Textile LLC");
    const f = r.facts;
    expect(fact(f, "doc_number").value).toBe("INV-045");
    expect(fact(f, "doc_date").value).toBe("2026-11-17");
    expect(fact(f, "lc_number_ref").value).toBe("LC-2026-001");
    expect(fact(f, "seller_name").value).toBe("Azam Textile LLC");
    expect(fact(f, "buyer_name").value).toBe("Berlin Fashion GmbH");
    expect(fact(f, "goods_description").value).toBe("100% COTTON T-SHIRTS");
    expect(fact(f, "currency").value).toBe("USD");
    expect(fact(f, "total_quantity")).toMatchObject({ value: 100000, unit: "PCS", rawText: "100 000 PCS", status: "extracted" });
    expect(fact(f, "total_amount")).toMatchObject({ value: 500000, unit: "USD" });
    expect(fact(f, "incoterms")).toMatchObject({ value: "DAP BERLIN", rawText: "DAP BERLIN (INCOTERMS 2020)" });
    expect(fact(f, "origin_country").value).toBe("UZBEKISTAN");
    expect(fact(f, "signed").value).toBe(true);
    expect(fact(f, "stamp_present").value).toBe(true);
    expect(fact(f, "item.quantity", "1").value).toBe(100000);
    expect(fact(f, "item.unit_price", "1")).toMatchObject({ value: 5, unit: "USD" });
    expect(fact(f, "item.amount", "1").value).toBe(500000);
    expect(f.every((x) => x.source === "text")).toBe(true);
  });

  it("PL-01 v1 keeps 99 PCS / CTN with the stated total 100 000 (never corrected)", async () => {
    const r = await extractDocumentFacts("PACKING_LIST", load("PL-01_v1.pdf"), "ru");
    const f = r.facts;
    expect(r.label).toBe("PL-01");
    expect(fact(f, "invoice_number_ref").value).toBe("INV-045");
    const pcs = fact(f, "item.pcs_per_carton", "1");
    expect(pcs).toMatchObject({ value: 99, rawText: "99 PCS / CTN", unit: "PCS/CTN", page: 3, status: "extracted" });
    expect(fact(f, "item.cartons", "1")).toMatchObject({ value: 1000, unit: "CTN" });
    expect(fact(f, "item.quantity", "1").value).toBe(100000);
    expect(fact(f, "total_quantity").value).toBe(100000);
    expect(fact(f, "total_packages")).toMatchObject({ value: 1000, unit: "CTN" });
    expect(fact(f, "package_unit").value).toBe("CTN");
    expect(fact(f, "net_weight")).toMatchObject({ value: 20000, unit: "kg" });
    expect(fact(f, "gross_weight")).toMatchObject({ value: 21000, unit: "kg", rawText: "21 000 KG" });
    expect(fact(f, "item.gross_weight", "1").value).toBe(21000);
  });

  it("PL-01 v2 has 100 PCS / CTN", async () => {
    const r = await extractDocumentFacts("PACKING_LIST", load("PL-01_v2.pdf"), "ru");
    expect(fact(r.facts, "item.pcs_per_carton", "1").value).toBe(100);
    expect(fact(r.facts, "doc_date").value).toBe("2026-11-20");
  });

  it("CMR-7781", async () => {
    const r = await extractDocumentFacts("CMR", load("CMR-7781.pdf"), "ru");
    const f = r.facts;
    expect(r.label).toBe("CMR-7781");
    expect(r.issuer).toBe("Silk Road Trans LLC");
    expect(fact(f, "doc_date").value).toBe("2026-11-18");
    expect(fact(f, "shipment_date").value).toBe("2026-11-18");
    expect(fact(f, "place_of_receipt").value).toBe("TASHKENT, UZBEKISTAN");
    expect(fact(f, "place_of_delivery").value).toBe("BERLIN, GERMANY");
    expect(fact(f, "consignee_name").value).toBe("Berlin Fashion GmbH");
    expect(fact(f, "seller_name").value).toBe("Azam Textile LLC");
    expect(fact(f, "total_packages")).toMatchObject({ value: 1000, unit: "CTN" });
    expect(fact(f, "gross_weight")).toMatchObject({ value: 21000, unit: "kg" });
    expect(fact(f, "carrier_name").value).toBe("Silk Road Trans LLC");
    expect(fact(f, "vehicle_number").value).toBe("01 A 777 AA");
    expect(fact(f, "carrier_mark_present").value).toBe(true);
    expect(fact(f, "invoice_number_ref").value).toBe("INV-045");
  });

  it("CO UZ-CO-2026-0457", async () => {
    const r = await extractDocumentFacts("CERT_ORIGIN", load("CO-UZ-2026-0457.pdf"), "ru");
    const f = r.facts;
    expect(r.label).toBe("UZ-CO-2026-0457");
    expect(r.issuer).toBe("Chamber of Commerce and Industry of Uzbekistan");
    expect(fact(f, "doc_date").value).toBe("2026-11-18");
    expect(fact(f, "origin_country").value).toBe("UZBEKISTAN");
    expect(fact(f, "goods_description").value).toBe("COTTON T-SHIRTS");
    expect(fact(f, "invoice_number_ref").value).toBe("INV-045");
    expect(fact(f, "total_packages")).toMatchObject({ value: 1000, unit: "CTN" });
    expect(fact(f, "gross_weight").value).toBe(21000);
    expect(fact(f, "signed").value).toBe(true);
    expect(fact(f, "stamp_present").value).toBe(true);
  });

  it("marks missing core fields and unreadable values", async () => {
    const r = await extractDocumentFacts(
      "INVOICE",
      { buffer: Buffer.from("COMMERCIAL INVOICE\nInvoice No.:   INV-9\nInvoice Date:   03/04/26\nTotal amount:   USD 1,000"), mimeType: "text/plain", filename: "inv.txt" },
      "en",
    );
    expect(fact(r.facts, "doc_date")).toMatchObject({ value: null, status: "unreadable", rawText: "03/04/26" });
    expect(fact(r.facts, "total_amount")).toMatchObject({ value: null, status: "unreadable", rawText: "USD 1,000" });
    expect(fact(r.facts, "signed").status).toBe("missing");
    expect(r.warnings.length).toBe(1);
  });

  it("makeFact normalizes weights in tonnes to kg", () => {
    const f = makeFact({ field: "gross_weight", rawText: "21 t", page: 1, quote: "21 t" }, "text");
    expect(f).toMatchObject({ value: 21000, unit: "kg", rawText: "21 t", status: "extracted" });
  });
});

describe("roadmap suggestions", () => {
  it("returns [] when AI is disabled", async () => {
    const { terms } = await extractLcTerms(load("LC-2026-001.pdf"), "ru");
    expect(await suggestRoadmapTasks({ terms, baseTasks: [], today: "2026-11-02", lang: "ru" })).toEqual([]);
  });
});
