/**
 * QA fixes in the deal workspace: the LC timeline (actual shipment, legal presentation day), localized reason codes,
 * extraction warnings, the printed «Совпадает» list and the print footer.
 */
import fs from "node:fs";
import path from "node:path";
import type { ReactElement } from "react";
import { describe, expect, it } from "vitest";
import { dictionaries, } from "@/lib/i18n/dict";
import { translate } from "@/lib/i18n";
import type { DealDetail, DeadlineInfo, DocumentVersion, Finding, FindingRef } from "@/lib/types";
import {
  actualShipmentDate,
  cssContentString,
  cssPageCounter,
  extractionWarning,
  groupPassedByRule,
  reasonText,
  timelineModel,
} from "./helpers";

const root = path.resolve(__dirname, "../../..");
const t = (k: string, v?: Record<string, string | number>) => translate("ru", k, v);

const DL: DeadlineInfo = {
  latestShipmentDate: "2026-11-20",
  expiryDate: "2026-12-15",
  shipmentDate: "2026-11-18",
  presentationPeriodDays: 10,
  presentationPeriodSource: "lc",
  lastPresentationDate: "2026-11-28", // Saturday
  recommendedPresentationDate: "2026-11-27",
  limitingFactor: "period",
  basis: "18.11 + 10 дн. = 28.11 (суббота) → подать до пт 27.11",
  warnings: ["28.11.2026 — суббота. Ст. 29 UCP 600 …", "Плавающие праздники …"],
};

function doc(p: Partial<DocumentVersion>): DocumentVersion {
  return {
    id: "d", dealId: "deal", docType: "CMR", documentKey: "k", label: "CMR-1", version: 1, previousVersionId: null,
    filename: "f.pdf", mimeType: "application/pdf", sizeBytes: 1, sha256: "x", pages: 1, issuer: null, source: "upload",
    status: "ready", statusMessage: null, extractor: "ai", superseded: false, createdAt: "2026-11-19T10:00:00Z", createdBy: null,
    ...p,
  };
}

function detailWith(p: { deadlines?: DeadlineInfo; documents?: DocumentVersion[]; planned?: string | null }): Pick<DealDetail, "deadlines" | "documents" | "deal"> {
  return {
    deadlines: p.deadlines ?? DL,
    documents: p.documents ?? [doc({})],
    deal: { plannedShipmentDate: p.planned ?? null } as DealDetail["deal"],
  };
}

describe("timeline: the shipment mark is the actual shipment once the CMR says so (CF-3, D2)", () => {
  it("shipped before the latest date → «done» at the CMR date, the LC date as a sub-line, the window adds up", () => {
    const m = timelineModel(DL, "2026-11-01", [], "2026-12-19", "2026-11-18")!;
    const ship = m.marks.find((x) => x.key === "shipment")!;
    expect(ship.date).toBe("2026-11-18");
    expect(ship.state).toBe("done");
    expect(ship.shipped).toBe(true);
    expect(ship.sub).toEqual({ kind: "latest", date: "2026-11-20" });
    // window 18.11 → 28.11 starts exactly at the mark: «10 дн.» reads true on the axis
    const pres = m.marks.find((x) => x.key === "presentation")!;
    expect(m.window).toEqual({ from: ship.pos, to: pres.pos, days: 10 });
  });

  it("shipped after the latest date → late by the real number of days, never «done»", () => {
    const m = timelineModel(DL, "2026-11-01", [], "2026-12-19", "2026-11-23")!;
    const ship = m.marks.find((x) => x.key === "shipment")!;
    expect(ship.state).toBe("overdue");
    expect(ship.lateBy).toBe(3);
  });

  it("not shipped yet → the latest shipment date, overdue once it passed (as before)", () => {
    const m = timelineModel(DL, "2026-11-01", [], "2026-12-19")!;
    const ship = m.marks.find((x) => x.key === "shipment")!;
    expect(ship.date).toBe("2026-11-20");
    expect(ship.state).toBe("overdue");
    expect(ship.shipped).toBeUndefined();
  });
});

describe("timeline: «Подача» counts from the legal last day; the recommended day is a hint (CF-5)", () => {
  it("overdue days match rule 15 (from 28.11, not 27.11)", () => {
    const m = timelineModel(DL, "2026-11-01", [], "2026-12-19", "2026-11-18")!;
    const pres = m.marks.find((x) => x.key === "presentation")!;
    expect(pres.date).toBe("2026-11-28");
    expect(pres.days).toBe(-21);
    expect(pres.state).toBe("overdue");
    expect(pres.sub).toEqual({ kind: "recommended", date: "2026-11-27" });
  });

  it("no weekend shift → no hint", () => {
    const m = timelineModel({ ...DL, lastPresentationDate: "2026-11-27", recommendedPresentationDate: "2026-11-27" }, null, [], "2026-11-20")!;
    expect(m.marks.find((x) => x.key === "presentation")!.sub).toBeUndefined();
  });
});

describe("actual shipment date on the client", () => {
  it("a read CMR with a date that is not the plan → actual", () => {
    expect(actualShipmentDate(detailWith({}))).toBe("2026-11-18");
  });
  it("no transport document, a superseded or unread one → unknown", () => {
    expect(actualShipmentDate(detailWith({ documents: [doc({ docType: "INVOICE" })] }))).toBeNull();
    expect(actualShipmentDate(detailWith({ documents: [doc({ superseded: true })] }))).toBeNull();
    expect(actualShipmentDate(detailWith({ documents: [doc({ status: "processing" })] }))).toBeNull();
  });
  it("the date is the deal's plan, or the engine says the actual date is unknown → unknown", () => {
    expect(actualShipmentDate(detailWith({ planned: "2026-11-18" }))).toBeNull();
    const unknown = { ...DL, shipmentDate: "2026-11-20", warnings: ["Фактическая дата отгрузки ещё неизвестна — расчёт от …"] };
    expect(actualShipmentDate(detailWith({ deadlines: unknown }))).toBeNull();
  });
  it("the server's own shipmentSource wins when present", () => {
    const planned = { ...DL, shipmentSource: "planned" } as DeadlineInfo;
    expect(actualShipmentDate(detailWith({ deadlines: planned }))).toBeNull();
    const actual = { ...DL, shipmentSource: "actual" } as DeadlineInfo;
    expect(actualShipmentDate(detailWith({ deadlines: actual, documents: [] }))).toBe("2026-11-18");
  });
});

describe("reason codes are words, never «missing» (CF-7)", () => {
  it("known codes → localized, suffixed codes → their base, unknown codes → hidden, sentences → as they are", () => {
    expect(reasonText("missing", t)).toBe("нет в документе");
    expect(reasonText("not_required_by:LC v2", t)).toBe("LC этого не требует");
    expect(translate("en", "deal.check.reasonCode.no_dates")).toBe("the LC has no dates");
    expect(reasonText("some_new_code", t)).toBeNull();
    expect(reasonText("Морской документ проверяется вручную.", t)).toBe("Морской документ проверяется вручную.");
    expect(reasonText(undefined, t)).toBeNull();
    expect(reasonText(42, t)).toBeNull();
  });

  it("every reason code the engine writes has a text in ru / uz / en", () => {
    const dir = path.join(root, "src/lib/engine");
    const files: string[] = [];
    const walk = (d: string) => {
      for (const f of fs.readdirSync(d, { withFileTypes: true })) {
        if (f.isDirectory()) {
          if (f.name !== "__tests__") walk(path.join(d, f.name));
        } else if (f.name.endsWith(".ts")) files.push(path.join(d, f.name));
      }
    };
    walk(dir);
    const codes = new Set<string>();
    for (const f of files) {
      const src = fs.readFileSync(f, "utf8");
      for (const m of src.matchAll(/reason: ["`]([a-z][a-z_]*)(?::|["`])/g)) codes.add(m[1]);
      for (const m of src.matchAll(/reason: (?:rd \? )?"([a-z][a-z_]*)"/g)) codes.add(m[1]);
    }
    for (const r of ["absent", "unreadable", "missing", "invalid"]) codes.add(r); // fieldValue() result reasons
    expect(codes.size).toBeGreaterThan(20);
    const missing = [...codes].flatMap((c) =>
      (["ru", "uz", "en"] as const).filter((l) => !dictionaries[l][`deal.check.reasonCode.${c}`]).map((l) => `${l}:${c}`),
    );
    expect(missing).toEqual([]);
  });
});

describe("extraction warning on a read document (CF-2)", () => {
  it("the reader's own warning on a ready document is shown as is", () => {
    const w = "Сервис ИИ сейчас недоступен — использовано чтение текстового слоя. Проверьте значения вручную.";
    expect(extractionWarning(doc({ docType: "LC", extractor: "text", statusMessage: w }), true, t)).toBe(w);
  });
  it("a text-layer read while the AI is on → a plain warning; AI off (demo) or AI read → nothing", () => {
    expect(extractionWarning(doc({ extractor: "text" }), true, t)).toBe(t("deal.docs.textFallback"));
    expect(extractionWarning(doc({ extractor: "text" }), false, t)).toBeNull();
    expect(extractionWarning(doc({ extractor: "ai" }), true, t)).toBeNull();
  });
  it("errors and documents still being read are not «warnings»", () => {
    expect(extractionWarning(doc({ status: "error", statusMessage: "boom" }), true, t)).toBeNull();
    expect(extractionWarning(doc({ status: "processing", extractor: null }), true, t)).toBeNull();
  });
});

describe("printed «Совпадает» list: one line per rule with documents and pages (D7)", () => {
  const ref = (p: Partial<FindingRef>): FindingRef => ({
    documentVersionId: "v", docType: "INVOICE", docLabel: "INV-045 v1", field: null, itemKey: null, page: 1, quote: null, value: null, factId: null, ...p,
  });
  const f = (p: Partial<Finding>): Finding => ({
    id: Math.random().toString(36), key: "k", ruleCode: "04", ruleVersion: "04@1", status: "ok", severity: "info", title: "Номера", message: "",
    action: null, responsible: null, requirementQuote: null, details: {}, refs: [], affectedDocumentVersionIds: [], ...p,
  });

  it("groups by rule, names each document once with its first page, LC refs only when nothing else", () => {
    const groups = groupPassedByRule([
      f({ ruleCode: "05", refs: [ref({ docLabel: "LC-2026-001", docType: "LC", documentVersionId: null }), ref({ docLabel: "INV-045 v1", page: 2 })] }),
      f({ ruleCode: "04", refs: [ref({ docLabel: "INV-045 v1", page: 3 }), ref({ docLabel: "CMR-1 v1", docType: "CMR", page: 1 })] }),
      f({ ruleCode: "04", refs: [ref({ docLabel: "INV-045 v1", page: 1 })] }),
      f({ ruleCode: "04", refs: [ref({ docLabel: "CMR-1 v1", docType: "CMR", page: 1 })] }),
      f({ ruleCode: "16", status: "not_applicable", refs: [ref({ docLabel: "LC-2026-001", docType: "LC", page: 2, documentVersionId: null })] }),
    ]);
    expect(groups.map((g) => g.ruleCode)).toEqual(["04", "05", "16"]);
    expect(groups[0]).toMatchObject({ status: "ok", docs: [{ label: "INV-045 v1", page: 1 }, { label: "CMR-1 v1", page: 1 }] });
    expect(groups[1].docs).toEqual([{ label: "INV-045 v1", page: 2 }]);
    expect(groups[2]).toMatchObject({ status: "not_applicable", docs: [{ label: "LC-2026-001", page: 2 }] });
  });

  it("a rule with passed and not applicable findings is «mixed»", () => {
    const g = groupPassedByRule([f({ ruleCode: "12" }), f({ ruleCode: "12", status: "not_applicable" })]);
    expect(g[0].status).toBe("mixed");
  });
});

describe("print footer (D4)", () => {
  it("builds a safe CSS string and a page counter from the localized template", () => {
    expect(cssContentString('LC "A" \\ </style>')).toBe('"LC \\"A\\" \\\\ /style"');
    expect(cssPageCounter("стр. {n} из {m}")).toBe('"стр. " counter(page) " из " counter(pages)');
    expect(cssPageCounter(translate("uz", "deal.report.pageOf"))).toBe('counter(pages) " dan " counter(page) "-bet"');
    expect(cssPageCounter(translate("en", "deal.report.pageOf"))).toBe('"page " counter(page) " of " counter(pages)');
  });
});

describe("timeline renders the real shipment and the recommended day", () => {
  async function render(node: ReactElement): Promise<string> {
    const { renderToStaticMarkup } = await import("react-dom/server");
    const React = await import("react");
    const { I18nProvider } = await import("@/lib/i18n");
    const h = React.createElement as unknown as (type: unknown, props?: unknown, ...children: unknown[]) => ReactElement;
    return renderToStaticMarkup(h(I18nProvider, { initialLang: "ru" }, node));
  }

  it("shipped on time: «Отгружено в срок», the LC's latest day under it, never «Просрочено» on the shipment", async () => {
    const React = await import("react");
    const { DeadlinesPanel } = await import("./DeadlinesPanel");
    const html = await render(
      React.createElement(DeadlinesPanel, { deadlines: DL, today: "2026-12-19", tasks: [], issueDate: "2026-11-01", actualShipment: "2026-11-18" }),
    );
    expect(html).toContain("Отгружено в срок");
    expect(html).toContain("последний день 20.11");
    expect(html).toContain("18.11.2026");
    // the presentation is overdue from the legal day: 28.11 → 19.12 = 21 days, like rule 15
    expect(html).toContain("Просрочено на 21 дн.");
    expect(html).not.toContain("Просрочено на 29 дн.");
    // overdue: no lime «подайте до» note, the weekend explanation stays in «Как посчитаны даты»
    expect(html).not.toContain("Подайте документы до");
    expect(html).toContain("28.11.2026 — суббота");
  });

  it("presentation ahead on a Saturday: the legal day with «лучше до пт 27.11» and the lime note", async () => {
    const React = await import("react");
    const { DeadlinesPanel } = await import("./DeadlinesPanel");
    const html = await render(
      React.createElement(DeadlinesPanel, { deadlines: DL, today: "2026-11-21", tasks: [], issueDate: "2026-11-01", actualShipment: "2026-11-18" }),
    );
    expect(html).toContain("28.11.2026");
    expect(html).toContain("лучше до пт 27.11");
    expect(html).toContain("Подайте документы до 27.11.2026");
  });
});
