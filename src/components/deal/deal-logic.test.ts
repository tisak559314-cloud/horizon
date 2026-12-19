import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { deal } from "@/lib/i18n/dict/deal";
import { dictionaries } from "@/lib/i18n/dict";
import type { DealDetail, DocumentVersion, Fact, Finding, RoadmapTask } from "@/lib/types";
import {
  amendedFields,
  formatValue,
  groupDocuments,
  groupFacts,
  isProcessing,
  nextHardDeadline,
  parseTab,
  parseUserNumber,
  prettyModel,
  requiredCoverage,
  sortFindings,
  sortTasks,
} from "./helpers";
import { referenceTerms } from "@/lib/fixtures/lc2026001";

const root = path.resolve(__dirname, "../../..");

function doc(p: Partial<DocumentVersion>): DocumentVersion {
  return {
    id: "d", dealId: "deal", docType: "PACKING_LIST", documentKey: "k", label: "PL-01", version: 1, previousVersionId: null,
    filename: "f.pdf", mimeType: "application/pdf", sizeBytes: 1, sha256: "x", pages: 1, issuer: null, source: "upload",
    status: "ready", statusMessage: null, extractor: "text", superseded: false, createdAt: "2026-11-19T10:00:00Z", createdBy: null,
    ...p,
  };
}

function finding(p: Partial<Finding>): Finding {
  return {
    id: "f", key: "k", ruleCode: "10", ruleVersion: "10@1.0", status: "ok", severity: "info", title: "", message: "", action: null,
    responsible: null, requirementQuote: null, details: {}, refs: [], affectedDocumentVersionIds: [], ...p,
  };
}

function task(p: Partial<RoadmapTask>): RoadmapTask {
  return {
    id: "t", dealId: "deal", kind: "custom", title: "", description: null, dueDate: null, hard: false, status: "todo", responsible: null,
    docType: null, source: "rules", dateBasis: null, order: 0, createdAt: "", completedAt: null, ...p,
  };
}

describe("deal dictionary", () => {
  it("ru / uz / en have the same keys and no empty values", () => {
    const keys = Object.keys(deal.ru).sort();
    expect(Object.keys(deal.uz).sort()).toEqual(keys);
    expect(Object.keys(deal.en).sort()).toEqual(keys);
    for (const lang of ["ru", "uz", "en"] as const) for (const k of keys) expect(deal[lang][k], `${lang}:${k}`).toBeTruthy();
  });

  it("every literal t(\"deal.…\") / t(\"…\") key used in deal files exists in all three languages", () => {
    const files = [
      ...fs.readdirSync(path.join(root, "src/components/deal")).filter((f) => f.endsWith(".tsx") || f.endsWith(".ts")).map((f) => `src/components/deal/${f}`),
      "src/app/deals/[id]/page.tsx",
      "src/app/deals/[id]/documents/[versionId]/page.tsx",
      "src/app/deals/[id]/report/[runId]/page.tsx",
    ];
    const missing: string[] = [];
    for (const f of files) {
      const src = fs.readFileSync(path.join(root, f), "utf8");
      for (const m of src.matchAll(/\b(?:t|tUi)\("([a-zA-Z][\w.]*)"/g)) {
        for (const lang of ["ru", "uz", "en"] as const) if (!dictionaries[lang][m[1]]) missing.push(`${f}: ${lang}:${m[1]}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it("templated key families are complete", () => {
    const fam = [
      ...["pending", "accepted", "rejected"].map((s) => `deal.amend.status.${s}`),
      ...["ai", "text", "manual", "seed", "generated"].map((s) => `deal.extractor.${s}`),
      ...["sight", "deferred", "acceptance", "negotiation", "mixed", "unknown"].map((s) => `deal.pay.${s}`),
      ...["about", "maximum", "minimum", "exact"].map((s) => `deal.qualifier.${s}`),
      ...["about", "maximum", "minimum", "exact"].map((s) => `deal.qualifierName.${s}`),
      "deal.terms.allowed",
      "deal.terms.prohibited",
    ];
    for (const lang of ["ru", "uz", "en"] as const) for (const k of fam) expect(dictionaries[lang][k], `${lang}:${k}`).toBeTruthy();
  });
});

describe("deal helpers", () => {
  it("parseTab falls back to overview", () => {
    expect(parseTab("check")).toBe("check");
    expect(parseTab("documents")).toBe("documents");
    expect(parseTab("builder")).toBe("overview");
    expect(parseTab(null)).toBe("overview");
  });

  it("groups versions by documentKey, newest first, older ones kept", () => {
    const g = groupDocuments([
      doc({ id: "pl1", documentKey: "pl", version: 1, superseded: true }),
      doc({ id: "inv", documentKey: "inv", docType: "INVOICE", label: "INV-045" }),
      doc({ id: "pl2", documentKey: "pl", version: 2 }),
      doc({ id: "lc", documentKey: "lc", docType: "LC", label: "LC-2026-001" }),
    ]);
    expect(g.map((x) => x.latest.id)).toEqual(["lc", "inv", "pl2"]);
    expect(g[2].older.map((x) => x.id)).toEqual(["pl1"]);
  });

  it("polls while a document is processing", () => {
    expect(isProcessing([doc({ status: "ready" })])).toBe(false);
    expect(isProcessing([doc({ status: "processing" })])).toBe(true);
    expect(isProcessing([doc({ status: "uploaded" })])).toBe(true);
  });

  it("matches required documents of the reference LC by type, ignoring superseded and failed ones", () => {
    const terms = referenceTerms();
    const cov = requiredCoverage(terms, [
      doc({ id: "pl", docType: "PACKING_LIST" }),
      doc({ id: "inv-old", docType: "INVOICE", superseded: true }),
      doc({ id: "cmr", docType: "CMR", status: "error" }),
    ]);
    expect(cov.length).toBe(terms.requiredDocuments.length);
    expect(cov.find((c) => c.docType === "PACKING_LIST")?.document?.id).toBe("pl");
    expect(cov.find((c) => c.docType === "INVOICE")?.document).toBeNull();
    expect(cov.find((c) => c.docType === "CMR")?.document).toBeNull();
    expect(requiredCoverage(null, [])).toEqual([]);
  });

  it("orders findings discrepancy → needs_review → ok → not_applicable", () => {
    const s = sortFindings([
      finding({ id: "a", status: "ok" }),
      finding({ id: "b", status: "not_applicable" }),
      finding({ id: "c", status: "needs_review" }),
      finding({ id: "d", status: "discrepancy", severity: "minor" }),
      finding({ id: "e", status: "discrepancy", severity: "critical" }),
    ]);
    expect(s.map((f) => f.id)).toEqual(["e", "d", "c", "a", "b"]);
  });

  it("finds the next open hard deadline", () => {
    const tasks = [
      task({ id: "soft", dueDate: "2026-12-20" }),
      task({ id: "done", hard: true, dueDate: "2026-12-21", status: "done" }),
      task({ id: "ship", hard: true, dueDate: "2026-12-29" }),
      task({ id: "exp", hard: true, dueDate: "2027-01-18" }),
      task({ id: "past", hard: true, dueDate: "2026-12-01" }),
    ];
    expect(nextHardDeadline(tasks, "2026-12-19")?.id).toBe("ship");
    expect(nextHardDeadline([task({ id: "past", hard: true, dueDate: "2026-12-01" })], "2026-12-19")?.id).toBe("past");
    expect(nextHardDeadline([], "2026-12-19")).toBeNull();
  });

  it("sorts roadmap tasks by date, undated last", () => {
    const s = sortTasks([task({ id: "x" }), task({ id: "b", dueDate: "2026-12-25" }), task({ id: "a", dueDate: "2026-12-20", order: 5 })]);
    expect(s.map((t) => t.id)).toEqual(["a", "b", "x"]);
  });

  it("puts unreadable / missing facts first and groups line items", () => {
    const f = (id: string, p: Partial<Fact>): Fact => ({
      id, documentVersionId: "d", field: "doc_number", itemKey: null, valueType: "text", rawText: null, value: null, unit: null, page: 1,
      bbox: null, quote: null, confidence: null, status: "extracted", source: "text", confirmedBy: null, confirmedAt: null, note: null, ...p,
    });
    const g = groupFacts([
      f("ok", { status: "confirmed" }),
      f("miss", { status: "missing", field: "signed" }),
      f("l1", { itemKey: "1", field: "item.cartons" }),
      f("l2", { itemKey: "2", field: "item.pcs_per_carton", status: "unreadable" }),
    ]);
    expect(g.header.map((x) => x.id)).toEqual(["miss", "ok"]);
    expect(g.items.map((x) => x.itemKey)).toEqual(["2", "1"]);
  });

  it("never rounds a user-entered number silently", () => {
    expect(parseUserNumber("99")).toBe(99);
    expect(parseUserNumber("100 000")).toBe(100000);
    expect(parseUserNumber("12,5")).toBe(12.5);
    expect(parseUserNumber("")).toBeNull();
    expect(Number.isNaN(parseUserNumber("1.000,50") as number)).toBe(true);
    expect(Number.isNaN(parseUserNumber("abc") as number)).toBe(true);
  });

  it("formats values for display", () => {
    const yn = { yes: "Да", no: "Нет" };
    expect(formatValue("2026-11-20", "ru", yn)).toBe("20.11.2026");
    expect(formatValue(true, "ru", yn)).toBe("Да");
    expect(formatValue(null, "ru", yn)).toBe("—");
    expect(formatValue(99, "ru", yn)).toBe("99");
  });

  it("marks amended fields only for accepted amendments", () => {
    const base = { dealId: "d", date: null, text: "", documentVersionId: null, createdAt: "" };
    const s = amendedFields([
      { ...base, id: "1", number: 1, status: "accepted", changes: { latestShipmentDate: "2026-11-25" } },
      { ...base, id: "2", number: 2, status: "pending", changes: { expiryDate: "2026-12-30" } },
    ]);
    expect([...s]).toEqual(["latestShipmentDate"]);
  });

  it("pretty-prints the model id", () => {
    expect(prettyModel("claude-opus-5-5")).toBe("Claude Opus 5.5");
    expect(prettyModel(null)).toBe("Claude");
  });
});

describe("refs", () => {
  it("drops duplicated references", async () => {
    const { uniqueRefs } = await import("./helpers");
    const r = { docLabel: "PL-01 v1", field: "item.pcs_per_carton", itemKey: "1", page: 3, quote: "1 000 CTN x 99 PCS" };
    expect(uniqueRefs([r, { ...r }, { ...r, itemKey: "2" }]).length).toBe(2);
  });
});

describe("roadmap: weekend shift never moves an internal task into the past", () => {
  it("softShift keeps today when the previous working day is already gone", async () => {
    const { softShift } = await import("@/lib/engine/roadmap");
    // 19.12.2026 is a Saturday: the previous working day (Fri 18.12) is in the past → today
    expect(softShift("2026-12-19", "2026-12-19")).toEqual({ date: "2026-12-19", clamped: true });
    expect(softShift("2026-12-20", "2026-12-19")).toEqual({ date: "2026-12-19", clamped: true });
    // a future weekend still moves to the previous working day
    expect(softShift("2026-12-26", "2026-12-19")).toEqual({ date: "2026-12-25", clamped: false });
    // an already overdue date is left as is (it really is overdue)
    expect(softShift("2026-12-12", "2026-12-19")).toEqual({ date: "2026-12-11", clamped: false });
  });

  it("a fresh roadmap 10 days before shipment has no overdue preparation task; hard dates unchanged", async () => {
    const { buildRoadmap } = await import("@/lib/engine");
    const today = "2026-12-19";
    const terms = { ...referenceTerms(), issueDate: today, latestShipmentDate: "2026-12-29", expiryDate: "2027-01-28" };
    const tasks = buildRoadmap(terms, { today, deal: { transportMode: "road", bankRole: "nominated", plannedShipmentDate: null }, presentDocTypes: [], lang: "ru" });
    const prod = tasks.find((x) => x.kind === "production")!;
    expect(prod.dueDate).toBe(today);
    expect(prod.dateBasis).toBe("29.12 − 10 дн. = 19.12");
    // shipment 30.12 → production raw date Sun 20.12 → Fri 18.12 is already past → today
    const t2 = buildRoadmap({ ...terms, latestShipmentDate: "2026-12-30" }, { today, deal: { transportMode: "road", bankRole: "nominated", plannedShipmentDate: null }, presentDocTypes: [], lang: "ru" });
    const prod2 = t2.find((x) => x.kind === "production")!;
    expect(prod2.dueDate).toBe(today);
    expect(prod2.dateBasis).toBe("30.12 − 10 дн. = 20.12 (воскресенье) → сегодня");
    for (const x of tasks.filter((t) => !t.hard && t.dueDate)) expect(x.dueDate! >= today).toBe(true);
    expect(tasks.find((x) => x.kind === "shipment")!.dueDate).toBe("2026-12-29");
  });
});

describe("AI verdict headline (rules fallback) reads naturally", () => {
  it("uses Russian plural forms", async () => {
    const { fixHeadline, ruPlural } = await import("@/lib/ai/summary");
    expect([1, 2, 5, 11, 21, 22, 112].map((n) => ruPlural(n, "a", "b", "c"))).toEqual(["a", "b", "c", "c", "a", "b", "c"]);
    expect(fixHeadline(1, 0, "ru")).toBe("1 расхождение — исправьте до подачи в банк");
    expect(fixHeadline(3, 0, "ru")).toBe("3 расхождения — исправьте до подачи в банк");
    expect(fixHeadline(0, 2, "ru")).toBe("2 пункта нужно проверить вручную");
    expect(fixHeadline(5, 1, "ru")).toBe("5 расхождений и 1 пункт на проверку — исправьте до подачи в банк");
    expect(fixHeadline(1, 0, "en")).toBe("1 discrepancy — fix before presenting to the bank");
    expect(fixHeadline(0, 1, "uz")).toBe("1 ta bandni qo'lda tekshirish kerak");
  });
});

describe("header primary action follows the deal state", () => {
  it("no LC → upload LC · no shipping docs → upload docs · stale/no run → check · open → finding · clear → report", async () => {
    const { primaryAction } = await import("./helpers");
    const lc = { confirmed: true } as unknown as DealDetail["lc"];
    const lcDoc = doc({ id: "l", docType: "LC" });
    const pl = doc({ id: "p", docType: "PACKING_LIST" });
    const summary = (d: number, r: number) => ({ ok: 3, discrepancy: d, needs_review: r, not_applicable: 0 });
    const run = (d: number, r: number, stale = false) =>
      ({ id: "r", status: "done", stale, result: { summary: summary(d, r) } }) as unknown as DealDetail["latestRun"];
    expect(primaryAction({ lc: null, documents: [], latestRun: null })).toBe("uploadLc");
    expect(primaryAction({ lc, documents: [lcDoc], latestRun: null })).toBe("uploadDocs");
    expect(primaryAction({ lc, documents: [lcDoc, pl], latestRun: null })).toBe("check");
    expect(primaryAction({ lc, documents: [lcDoc, pl], latestRun: run(1, 0, true) })).toBe("check");
    expect(primaryAction({ lc, documents: [lcDoc, pl], latestRun: run(1, 0) })).toBe("toFinding");
    expect(primaryAction({ lc, documents: [lcDoc, pl], latestRun: run(0, 0) })).toBe("report");
  });
});

describe("text helpers", () => {
  it("keeps numbers and units together", async () => {
    const { keepNumbers } = await import("./helpers");
    expect(keepNumbers("99 000 шт., итог 100 000 PCS")).toBe("99 000 шт., итог 100 000 PCS");
    expect(keepNumbers("Количество — 100000 PCS (ровно)")).toBe("Количество — 100 000 PCS (ровно)");
    expect(keepNumbers("LC-2026-001 от 2026 года")).toBe("LC-2026-001 от 2026 года");
  });
  it("finds repeated advice", async () => {
    const { repeats } = await import("./helpers");
    expect(repeats("Упаковочный лист: оригиналов: 2 — сверьте по оригиналам", ["Упаковочный лист: оригиналов: 2 — сверьте по оригиналам"])).toBe(true);
    expect(repeats("Не исправляйте цифры вручную в старом файле", ["Сверьте подписи и печати"])).toBe(false);
  });
});

describe("LC timeline", () => {
  const dl = {
    latestShipmentDate: "2026-12-29",
    expiryDate: "2027-01-18",
    shipmentDate: "2026-12-29",
    lastPresentationDate: "2027-01-08",
    recommendedPresentationDate: "2027-01-08",
    presentationPeriodDays: 10,
  };
  const task = (p: Partial<RoadmapTask>): RoadmapTask =>
    ({ id: "t", dealId: "d", kind: "production", title: "x", description: null, dueDate: null, hard: false, status: "todo", responsible: null, docType: null, source: "rules", dateBasis: null, order: 0, createdAt: "", completedAt: null, ...p }) as RoadmapTask;

  it("orders issue → shipment → presentation → expiry and places today", async () => {
    const { timelineModel } = await import("./helpers");
    const m = timelineModel(dl, "2026-12-18", [], "2026-12-19")!;
    expect(m.marks.map((x) => x.key)).toEqual(["issue", "shipment", "presentation", "expiry"]);
    expect(m.marks[0].pos).toBe(0);
    expect(m.marks[3].pos).toBe(1);
    expect(m.marks[1].state).toBe("upcoming");
    expect(m.marks[1].days).toBe(10);
    expect(m.today.pos).toBeCloseTo(1 / 31, 5);
    expect(m.window).toEqual({ from: m.marks[1].pos, to: m.marks[2].pos, days: 10 });
  });

  it("done and overdue states come from roadmap tasks; dots only for done or hard tasks in range", async () => {
    const { timelineModel } = await import("./helpers");
    const tasks = [
      task({ kind: "shipment", hard: true, status: "done", dueDate: "2026-12-29" }),
      task({ kind: "production", status: "done", dueDate: "2026-12-20", title: "a" }),
      task({ kind: "document_prep", status: "done", dueDate: "2026-12-20", title: "b" }),
      task({ kind: "certificate", status: "todo", dueDate: "2026-12-24" }),
      task({ kind: "repatriation", status: "done", dueDate: "2027-06-27" }),
    ];
    const m = timelineModel(dl, "2026-12-18", tasks, "2027-01-10")!;
    expect(m.marks.find((x) => x.key === "shipment")!.state).toBe("done");
    expect(m.marks.find((x) => x.key === "presentation")!.state).toBe("overdue");
    expect(m.dots).toHaveLength(1);
    expect(m.dots[0].titles).toEqual(["a", "b"]);
  });

  it("today far after expiry is clamped to the edge; expiry reads expired", async () => {
    const { timelineModel } = await import("./helpers");
    const m = timelineModel(dl, "2026-12-18", [], "2027-06-01")!;
    expect(m.today.clamped).toBe("after");
    expect(m.today.pos).toBe(1);
    expect(m.marks.find((x) => x.key === "expiry")!.state).toBe("expired");
    expect(m.marks.find((x) => x.key === "expiry")!.pos).toBeLessThan(1);
  });

  it("expiry is never «done»: closed after presentation, expired otherwise", async () => {
    const { timelineModel } = await import("./helpers");
    const tasks = [
      task({ kind: "presentation", hard: true, status: "done", dueDate: "2027-01-08" }),
      task({ kind: "expiry", hard: true, status: "done", dueDate: "2027-01-18" }),
    ];
    const closed = timelineModel(dl, "2026-12-18", tasks, "2027-02-01")!;
    expect(closed.marks.find((x) => x.key === "expiry")!.state).toBe("closed");
    const open = timelineModel(dl, "2026-12-18", tasks.slice(1), "2027-01-10")!;
    expect(open.marks.find((x) => x.key === "expiry")!.state).toBe("upcoming");
  });

  it("needs at least two dates", async () => {
    const { timelineModel } = await import("./helpers");
    expect(timelineModel({ ...dl, latestShipmentDate: null, expiryDate: null, lastPresentationDate: null, recommendedPresentationDate: null }, "2026-12-18", [], "2026-12-19")).toBeNull();
  });

  it("labels never overlap: close points go to a second lane, edges stay inside", async () => {
    const { assignLanes } = await import("./helpers");
    const r = assignLanes([0, 20, 400, 990], 150, 1000);
    expect(r[0]).toEqual({ lane: 0, left: 0, align: "start" });
    expect(r[1].lane).toBe(1);
    expect(r[2].lane).toBe(0);
    expect(r[3]).toEqual({ lane: 0, left: 850, align: "end" });
    for (let i = 0; i < r.length; i++)
      for (let j = i + 1; j < r.length; j++)
        if (r[i].lane === r[j].lane) expect(Math.abs(r[i].left - r[j].left)).toBeGreaterThanOrEqual(150);
  });
});

describe("deal texts in another language", () => {
  it("swaps the known basis words, keeps numbers and dates", async () => {
    const { localizeBasis } = await import("./helpers");
    expect(localizeBasis("29.12 − 10 дн. = 19.12", "ru", "uz")).toBe("29.12 − 10 kun = 19.12");
    expect(localizeBasis("18.11 + 10 дн. = 28.11 (суббота) → подать до пт 27.11", "ru", "en")).toBe(
      "18.11 + 10 days = 28.11 (Saturday) → present by Fri 27.11",
    );
    expect(localizeBasis("27.11 + 5 банк. дн.", "ru", "uz")).toBe("27.11 + 5 bank kuni");
    expect(localizeBasis("условие LC", "ru", "ru")).toBe("условие LC");
  });
});
