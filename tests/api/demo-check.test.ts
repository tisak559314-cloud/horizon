/** D1: the check demo is the spec scenario moved to the present — one consistent, live story. */
import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import * as register from "@/app/api/auth/register/route";
import * as demo from "@/app/api/deals/demo/route";
import * as deal from "@/app/api/deals/[id]/route";
import { extractText } from "@/lib/ai";
import { addDays, diffDays } from "@/lib/engine";
import { getDocInternal } from "@/lib/server/repos/documents";
import { readStoredFile } from "@/lib/server/storage";
import { SCENARIO_TODAY, scenarioShift, shiftDatesDeep, shiftDatesInText, shiftPdfDates } from "@/lib/server/services/demo";
import { today } from "@/lib/server/util";
import type { DealDetail } from "@/lib/types";
import { Client, uniqueEmail } from "./helpers";

describe("date shift helpers", () => {
  it("scenarioShift moves by whole weeks and puts today 0–6 days after the scenario's today", () => {
    expect(scenarioShift(SCENARIO_TODAY)).toBe(0);
    expect(scenarioShift("2026-11-25")).toBe(0);
    expect(scenarioShift("2026-11-26")).toBe(7);
    expect(scenarioShift("2026-12-19")).toBe(28);
    expect(scenarioShift("2026-11-18")).toBe(-7);
    for (const t of ["2026-12-19", "2027-03-02", "2026-10-01"]) {
      const off = diffDays(addDays(SCENARIO_TODAY, scenarioShift(t)), t);
      expect(off).toBeGreaterThanOrEqual(0);
      expect(off).toBeLessThan(7);
    }
  });
  it("shifts every date format used by the samples and keeps other text", () => {
    expect(shiftDatesInText("2026-11-18", 28)).toBe("2026-12-16");
    expect(shiftDatesInText("18.11.2026", 28)).toBe("16.12.2026");
    expect(shiftDatesInText("INV-045 DATED 17 NOV 2026", 28)).toBe("INV-045 DATED 15 DEC 2026");
    expect(shiftDatesInText(":44C: LATEST DATE OF SHIPMENT 261120", 28)).toBe(":44C: LATEST DATE OF SHIPMENT 261218");
    expect(shiftDatesInText("261204 TASHKENT", 28)).toBe("270101 TASHKENT");
    expect(shiftDatesInText("LC-2026-001 / UZ-CO-2026-0457 / USD 500000 / 100000 PCS", 28)).toBe("LC-2026-001 / UZ-CO-2026-0457 / USD 500000 / 100000 PCS");
    expect(shiftDatesDeep({ a: ["2026-11-02", 5, null], b: { q: "x 261102" } }, 7)).toEqual({ a: ["2026-11-09", 5, null], b: { q: "x 261109" } });
  });
  it("sample PDF: the page text shows the shifted dates", async () => {
    const p = path.join(process.cwd(), "samples", "CMR-7781.pdf");
    if (!fs.existsSync(p)) return;
    const out = await shiftPdfDates(fs.readFileSync(p), 28);
    const t = await extractText({ buffer: out, mimeType: "application/pdf", filename: "CMR-7781.pdf" });
    const text = t.pages.join("\n");
    expect(text).toContain("16 DEC 2026");
    expect(text).not.toContain("18 NOV 2026");
    expect(text).toContain("CMR-7781");
  });
});

describe("check demo deal", () => {
  const c = new Client();
  let d: DealDetail;
  beforeAll(async () => {
    await c.call(register.POST, "POST", "/api/auth/register", { body: { email: uniqueEmail("d1"), password: "secret123", name: "D1", orgName: "D1 LLC" } });
    const r = await c.call(demo.POST, "POST", "/api/deals/demo", { body: { kind: "check" } });
    expect(r.status).toBe(201);
    const g = await c.call<DealDetail>(deal.GET, "GET", `/api/deals/${r.json.deal.id}`, { params: { id: r.json.deal.id } });
    d = g.json;
  }, 60_000);

  it("is live today: shipped on time, presentation ahead, LC valid", () => {
    const t0 = today();
    const dl = d.deadlines!;
    expect(dl.shipmentDate! <= t0).toBe(true);
    expect(dl.shipmentDate! <= dl.latestShipmentDate!).toBe(true);
    expect(dl.recommendedPresentationDate! >= t0).toBe(true);
    expect(dl.lastPresentationDate! >= t0).toBe(true);
    expect(d.effectiveTerms!.expiryDate! > t0).toBe(true);
    expect(d.deal.plannedPresentationDate).toBeNull();
  });

  it("roadmap: preparation and shipment done; check, presentation, expiry and payment open", () => {
    const by = (k: string) => d.tasks.find((t) => t.kind === k);
    expect(by("shipment")?.status).toBe("done");
    for (const k of ["precheck", "presentation", "expiry", "payment"]) expect(by(k)?.status, k).not.toBe("done");
  });

  it("the check: the rule 10 discrepancy is open, presentation is not late", () => {
    const f = d.latestRun!.result!.findings;
    expect(f.some((x) => x.ruleCode === "10" && x.status === "discrepancy")).toBe(true);
    expect(f.some((x) => x.ruleCode === "15" && x.status === "discrepancy")).toBe(false);
  });

  it("the stored CMR file and its text layer carry the same shipment date as the fact", async () => {
    const cmr = d.documents.find((x) => x.docType === "CMR")!;
    const internal = getDocInternal(cmr.id)!;
    const ship = d.deadlines!.shipmentDate!;
    const [y, m, dd] = ship.split("-");
    const mon = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"][+m - 1];
    if (cmr.mimeType === "application/pdf") {
      expect(internal.textPages.join("\n")).toContain(`${dd} ${mon} ${y}`);
      const bytes = readStoredFile(internal.orgId, internal.doc.sha256)!;
      const t = await extractText({ buffer: bytes, mimeType: "application/pdf", filename: cmr.filename });
      expect(t.pages.join("\n")).toContain(`${dd} ${mon} ${y}`);
    }
  });
});
