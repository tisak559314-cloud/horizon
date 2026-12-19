/** Unit tests: normalize, dates, cost, deadlines, roadmap. */
import { describe, expect, it } from "vitest";
import {
  PDF_EXAMPLE_SCENARIO, addDays, addWorkingDays, buildRoadmap, computeDeadlines, computeDelayScenario, currencyCode, delaySavings, diffDays,
  effectiveTerms, interestTable, isUzHoliday, isWeekend, normalizeParty, normalizeRef, parseDate, parseNumber, parseWeightKg,
  previousWorkingDay, RULE_CATALOG, RULES_VERSION, simpleInterest, todayInTashkent, weekdayName,
} from "@/lib/engine";
import { makeAmendment, REFERENCE_DEAL, referenceTerms, shiftedTerms } from "@/lib/fixtures/lc2026001";

describe("normalize", () => {
  it("parses numbers in different formats", () => {
    expect(parseNumber("100 000")).toEqual({ value: 100000, ambiguous: false });
    expect(parseNumber("1.000,50")).toEqual({ value: 1000.5, ambiguous: false });
    expect(parseNumber("1,000.50")).toEqual({ value: 1000.5, ambiguous: false });
    expect(parseNumber("21 000,00")).toEqual({ value: 21000, ambiguous: false });
    expect(parseNumber("USD 500 000.00").value).toBe(500000);
    expect(parseNumber("1,000,000").value).toBe(1000000);
    expect(parseNumber("5.00")).toEqual({ value: 5, ambiguous: false });
  });
  it("flags 1,000 / 1.000 as ambiguous unless the decimal separator is known", () => {
    expect(parseNumber("1,000").ambiguous).toBe(true);
    expect(parseNumber("1.000").ambiguous).toBe(true);
    expect(parseNumber("1,000", { decimal: "." })).toEqual({ value: 1000, ambiguous: false });
    expect(parseNumber("1,000", { decimal: "," })).toEqual({ value: 1, ambiguous: false });
  });
  it("weights", () => {
    expect(parseWeightKg("21 t")).toEqual({ kg: 21000, ambiguous: false });
    expect(parseWeightKg("21 000 kg")).toEqual({ kg: 21000, ambiguous: false });
    expect(parseWeightKg("21000 KGS")).toEqual({ kg: 21000, ambiguous: false });
    expect(parseWeightKg("21,5 т")).toEqual({ kg: 21500, ambiguous: false });
    expect(parseWeightKg("21 000").ambiguous).toBe(true);
  });
  it("dates: 03/04/26 without a format is ambiguous", () => {
    expect(parseDate("03/04/26")).toEqual({ iso: null, ambiguous: true });
    expect(parseDate("03/04/26", "DMY")).toEqual({ iso: "2026-04-03", ambiguous: false });
    expect(parseDate("03/04/26", "MDY")).toEqual({ iso: "2026-03-04", ambiguous: false });
    expect(parseDate("18/11/2026")).toEqual({ iso: "2026-11-18", ambiguous: false });
    expect(parseDate("18.11.2026")).toEqual({ iso: "2026-11-18", ambiguous: false });
    expect(parseDate("2026-11-18")).toEqual({ iso: "2026-11-18", ambiguous: false });
    expect(parseDate("18 NOV 2026")).toEqual({ iso: "2026-11-18", ambiguous: false });
    expect(parseDate("18 ноября 2026 г.")).toEqual({ iso: "2026-11-18", ambiguous: false });
    expect(parseDate("261120", "YMD")).toEqual({ iso: "2026-11-20", ambiguous: false });
    expect(parseDate("31/02/2026").iso).toBeNull();
  });
  it("references keep leading zeros", () => {
    expect(normalizeRef(" inv - 045 ")).toBe("INV-045");
    expect(normalizeRef("INV-0045")).not.toBe(normalizeRef("INV-045"));
    expect(normalizeRef("INV–045")).toBe("INV-045");
  });
  it("parties: mixed script detection and legal forms", () => {
    const cyr = normalizeParty("Berlin Fashion GmbН");
    expect(cyr.mixedScript).toBe(true);
    expect(normalizeParty("Berlin Fashion GmbH").mixedScript).toBe(false);
    expect(normalizeParty("BERLIN FASHION G.M.B.H.").key).toBe(normalizeParty("Berlin Fashion GmbH").key);
    expect(normalizeParty("Azam Textile Limited Liability Company").key).toBe(normalizeParty("AZAM TEXTILE LLC").key);
  });
  it("currency", () => {
    expect(currencyCode("USD")).toEqual({ code: "USD", ambiguous: false });
    expect(currencyCode("US$")).toEqual({ code: "USD", ambiguous: false });
    expect(currencyCode("$")).toEqual({ code: null, ambiguous: true });
    expect(currencyCode("€").code).toBe("EUR");
  });
});

describe("dates", () => {
  it("2026-11-28 is a Saturday", () => {
    expect(isWeekend("2026-11-28")).toBe(true);
    expect(weekdayName("2026-11-28", "ru")).toBe("суббота");
    expect(weekdayName("2026-11-28", "uz")).toBe("shanba");
    expect(weekdayName("2026-11-28", "en")).toBe("Saturday");
    expect(isWeekend("2026-11-27")).toBe(false);
  });
  it("previousWorkingDay", () => {
    expect(previousWorkingDay("2026-11-28")).toBe("2026-11-27");
    expect(previousWorkingDay("2026-11-29")).toBe("2026-11-27");
    expect(previousWorkingDay("2026-11-27")).toBe("2026-11-27");
    // Dec 8 (Constitution Day) 2026 is a Tuesday
    expect(isUzHoliday("2026-12-08")).toBe(true);
    expect(previousWorkingDay("2026-12-08")).toBe("2026-12-07");
  });
  it("arithmetic in UTC", () => {
    expect(addDays("2026-11-18", 10)).toBe("2026-11-28");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-28", 2)).toBe("2026-03-30");
    expect(diffDays("2026-11-18", "2026-11-28")).toBe(10);
    expect(addWorkingDays("2026-11-27", 5)).toBe("2026-12-04");
  });
  it("todayInTashkent uses UTC+5", () => {
    expect(todayInTashkent(new Date("2026-11-18T19:30:00Z"))).toBe("2026-11-19");
    expect(todayInTashkent(new Date("2026-11-18T18:59:00Z"))).toBe("2026-11-18");
  });
});

describe("cost (spec p.10–12)", () => {
  it("simple interest with cents rounding", () => {
    expect(simpleInterest(350000, 12, 30, 365)).toBe(3452.05);
    expect(simpleInterest(350000, 12, 30, 360)).toBe(3500.0);
    expect(simpleInterest(40000, 18, 25, 365)).toBe(493.15);
    expect(simpleInterest(500000, 12, 30, 365)).toBe(4931.51);
  });
  it("interest table for $350 000 @ 12%", () => {
    expect(interestTable(350000, 12, [5, 10, 20, 30, 45, 60], 365)).toEqual([
      { days: 5, interest: 575.34 },
      { days: 10, interest: 1150.68 },
      { days: 20, interest: 2301.37 },
      { days: 30, interest: 3452.05 },
      { days: 45, interest: 5178.08 },
      { days: 60, interest: 6904.11 },
    ]);
  });
  it("PDF example scenario", () => {
    const r = computeDelayScenario(PDF_EXAMPLE_SCENARIO);
    expect(r.onTime.endBalance).toBe(110000);
    expect(r.delayed.shortfall).toBe(40000);
    expect(r.delayed.endBalance).toBe(-40000);
    expect(r.bridgeLoan).toEqual({ amount: 40000, days: 25, interest: 493.15 });
    expect(r.loanExtraInterest).toBe(3452.05);
    expect(r.extraCostsTotal).toBe(150);
    expect(r.totalExtraCost).toBe(4095.2);
    expect(r.balanceAfterCosts).toBe(105904.8);
    expect(r.dayZeroShortfallIfNoExtension).toBe(330000);
    expect(r.steps.length).toBeGreaterThan(0);
  });
  it("savings from 30 → 10 days on the first debt", () => {
    expect(delaySavings(350000, 12, 30, 10, 365)).toBe(2301.37);
  });
});

describe("deadlines (spec p.8)", () => {
  it("18.11 + 10 days = 28.11 Saturday → Friday 27.11", () => {
    const d = computeDeadlines(referenceTerms(), { shipmentDate: "2026-11-18", lang: "ru" });
    expect(d.presentationPeriodDays).toBe(10);
    expect(d.presentationPeriodSource).toBe("lc");
    expect(d.lastPresentationDate).toBe("2026-11-28");
    expect(d.recommendedPresentationDate).toBe("2026-11-27");
    expect(d.limitingFactor).toBe("period");
    expect(d.expiryDate).toBe("2026-12-04");
    expect(d.basis).toBe("18.11 + 10 дн. = 28.11 (суббота) → подать до пт 27.11");
    expect(d.warnings.join(" ")).toMatch(/29/);
  });
  it("UCP 14(c) default 21 days, limited by expiry", () => {
    const t = { ...referenceTerms(), presentationPeriodDays: null };
    const d = computeDeadlines(t, { shipmentDate: "2026-11-18", lang: "ru" });
    expect(d.presentationPeriodDays).toBe(21);
    expect(d.presentationPeriodSource).toBe("ucp_default");
    expect(d.lastPresentationDate).toBe("2026-12-04");
    expect(d.limitingFactor).toBe("expiry");
  });
  it("uz and en basis", () => {
    expect(computeDeadlines(referenceTerms(), { shipmentDate: "2026-11-18", lang: "en" }).basis).toBe("18.11 + 10 days = 28.11 (Saturday) → present by Fri 27.11");
    expect(computeDeadlines(referenceTerms(), { shipmentDate: "2026-11-18", lang: "uz" }).basis).toContain("shanba");
  });
});

describe("effectiveTerms", () => {
  it("applies only accepted amendments in order", () => {
    const a1 = makeAmendment({ id: "a1", number: 1, status: "accepted", changes: { latestShipmentDate: "2026-11-25" } });
    const a2 = makeAmendment({ id: "a2", number: 2, status: "pending", changes: { expiryDate: "2026-12-20" } });
    const a3 = makeAmendment({ id: "a3", number: 3, status: "rejected", changes: { amount: 1 } });
    const base = referenceTerms();
    const r = effectiveTerms(base, [a2, a3, a1]);
    expect(r.terms.latestShipmentDate).toBe("2026-11-25");
    expect(r.terms.expiryDate).toBe("2026-12-04");
    expect(r.terms.amount).toBe(500000);
    expect(r.applied).toEqual(["a1"]);
    expect(r.pending.map((a) => a.id)).toEqual(["a2"]);
    expect(base.latestShipmentDate).toBe("2026-11-20");
  });
});

describe("roadmap", () => {
  const tasks = buildRoadmap(referenceTerms(), {
    today: "2026-11-02",
    deal: { transportMode: "road", bankRole: "nominated", plannedShipmentDate: REFERENCE_DEAL.plannedShipmentDate },
    presentDocTypes: ["INVOICE"],
    lang: "ru",
  });
  it("is ordered by date with sequential order", () => {
    const dates = tasks.map((t) => t.dueDate ?? "9999");
    expect([...dates].sort()).toEqual(dates);
    expect(tasks.map((t) => t.order)).toEqual(tasks.map((_, i) => i));
    expect(tasks.every((t) => t.source === "rules")).toBe(true);
  });
  it("contains the hard milestones with correct dates", () => {
    const k = (kind: string) => tasks.find((t) => t.kind === kind)!;
    expect(k("shipment").dueDate).toBe("2026-11-20");
    expect(k("shipment").hard).toBe(true);
    expect(k("presentation").dueDate).toBe("2026-11-27");
    expect(k("presentation").hard).toBe(true);
    expect(k("expiry").dueDate).toBe("2026-12-04");
    expect(k("lc_review").dueDate).toBe("2026-11-05");
    expect(k("transport_doc").docType).toBe("CMR");
    expect(k("transport_doc").title).toBe("Получить накладную CMR");
    expect(k("precheck").title).toBe("Проверить комплект в Aniq");
    expect(k("certificate").docType).toBe("CERT_ORIGIN");
    expect(k("repatriation").dueDate).toBe(addDays("2026-11-18", 180));
    expect(k("payment").description).toMatch(/не обещание/);
  });
  it("marks documents already present as done", () => {
    const inv = tasks.find((t) => t.kind === "document_prep" && t.docType === "INVOICE")!;
    const pl = tasks.find((t) => t.kind === "document_prep" && t.docType === "PACKING_LIST")!;
    expect(inv.status).toBe("done");
    expect(pl.status).toBeUndefined();
  });
  it("soft tasks fall on working days", () => {
    for (const t of tasks.filter((x) => !x.hard && x.dueDate && x.kind !== "repatriation" && x.kind !== "transport_doc")) {
      expect(isWeekend(t.dueDate!)).toBe(false);
    }
  });
  it("demo terms: 10 days to shipment", () => {
    const t = shiftedTerms("2026-12-19", 10);
    expect(t.latestShipmentDate).toBe("2026-12-29");
    expect(diffDays(t.latestShipmentDate!, t.expiryDate!)).toBe(14);
    const en = buildRoadmap(t, { today: "2026-12-19", deal: { transportMode: "road", bankRole: "nominated", plannedShipmentDate: null }, presentDocTypes: [], lang: "en" });
    expect(en.find((x) => x.kind === "shipment")!.title).toBe("Latest shipment date");
  });
  it("CF-3: shipment milestone is done when the transport document shows shipment on or before the latest date", () => {
    const opts = (shipmentDate: string | null) => ({
      today: "2026-12-19", deal: { transportMode: "road" as const, bankRole: "nominated" as const, plannedShipmentDate: null },
      presentDocTypes: ["CMR" as const], shipmentDate, lang: "ru" as const,
    });
    const ship = (d: string | null) => buildRoadmap(referenceTerms(), opts(d)).find((t) => t.kind === "shipment")!;
    expect(ship("2026-11-18").status).toBe("done");
    expect(ship("2026-11-18").dateBasis).toMatch(/отгружено 18\.11/);
    expect(ship("2026-11-20").status).toBe("done"); // boundary day is allowed
    expect(ship("2026-11-21").status).toBeUndefined(); // late stays open
    expect(ship(null).status).toBeUndefined();
  });
  it("CF-3: deadlines say where the shipment date came from", () => {
    const t = referenceTerms();
    expect(computeDeadlines(t, { shipmentDate: "2026-11-18", shipmentSource: "actual", lang: "ru" }).shipmentSource).toBe("actual");
    expect(computeDeadlines(t, { shipmentDate: "2026-11-18", shipmentSource: "planned", lang: "ru" }).shipmentSource).toBe("planned");
    expect(computeDeadlines(t, { shipmentDate: null, lang: "ru" }).shipmentSource).toBe("latest");
    expect(computeDeadlines({ ...t, latestShipmentDate: null }, { shipmentDate: null, lang: "ru" }).shipmentSource).toBeNull();
    // a date without a stated source: the field is left out, so the UI keeps its own inference
    expect("shipmentSource" in computeDeadlines(t, { shipmentDate: "2026-11-18", lang: "ru" })).toBe(false);
  });
  it("RM-6: LC quotes keep one period, the amount is grouped with currency", () => {
    const t = referenceTerms();
    t.requiredDocuments = t.requiredDocuments.map((rd) => ({ ...rd, description: `${rd.description}.` }));
    for (const lang of ["ru", "uz", "en"] as const) {
      const list = buildRoadmap(t, { today: "2026-11-02", deal: { transportMode: "road", bankRole: "nominated", plannedShipmentDate: null }, presentDocTypes: [], lang });
      for (const task of list) expect(task.description ?? "").not.toMatch(/\.[»"]\./);
      const inv = list.find((x) => x.kind === "document_prep" && x.docType === "INVOICE")!;
      expect(inv.description).toContain(lang === "en" ? "500,000 USD" : "500 000 USD");
      expect(inv.description).not.toMatch(/500000/);
    }
  });
});

describe("catalog", () => {
  it("has 18 rules in 3 languages", () => {
    expect(RULES_VERSION).toBe("1.0.0");
    expect(RULE_CATALOG).toHaveLength(18);
    for (const r of RULE_CATALOG) for (const l of ["ru", "uz", "en"] as const) expect(r.title[l] && r.check[l] && r.example[l]).toBeTruthy();
  });
});
