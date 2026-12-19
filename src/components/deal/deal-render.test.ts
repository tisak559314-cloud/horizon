/**
 * SSR smoke test of the deal workspace with real data: the check demo (LC-2026-001 with PL v1 "99 PCS / CTN")
 * and the roadmap demo are seeded through the API route handlers (AI_MODE=mock), then the tabs are rendered.
 * Catches runtime errors in rendering and checks the key texts of spec p.17.
 */
import { beforeAll, describe, expect, it } from "vitest";
import type { ReactElement } from "react";
import * as login from "@/app/api/auth/login/route";
import * as demo from "@/app/api/deals/demo/route";
import * as dealRoute from "@/app/api/deals/[id]/route";
import * as checks from "@/app/api/deals/[id]/checks/route";
import * as runRoute from "@/app/api/runs/[id]/route";
import * as docRoute from "@/app/api/documents/[versionId]/route";
import { waitForIdle } from "@/lib/server/jobs";
import type { CheckRun, DealDetail, DocumentVersion, Fact, FactHistoryEntry, RunDiff } from "@/lib/types";
import { Client } from "../../../tests/api/helpers";

const c = new Client();
let checkDeal: DealDetail;
let roadmapDeal: DealDetail;
let run: { run: CheckRun; diff: RunDiff | null };
let plDoc: { document: DocumentVersion; facts: Fact[]; history: FactHistoryEntry[] };

async function detail(id: string): Promise<DealDetail> {
  const r = await c.call<DealDetail>(dealRoute.GET, "GET", `/api/deals/${id}`, { params: { id } });
  expect(r.status).toBe(200);
  return r.json;
}

beforeAll(async () => {
  expect((await c.call(login.POST, "POST", "/api/auth/login", { body: { email: "demo@aniq.uz", password: "demo12345" } })).status).toBe(200);
  const d1 = await c.call(demo.POST, "POST", "/api/deals/demo", { body: { kind: "check" } });
  const d2 = await c.call(demo.POST, "POST", "/api/deals/demo", { body: { kind: "roadmap" } });
  await waitForIdle();
  const id1 = d1.json.deal.id as string;
  const r = await c.call<{ run: CheckRun }>(checks.POST, "POST", `/api/deals/${id1}/checks`, { params: { id: id1 }, headers: { "Idempotency-Key": "render-1" } });
  expect([200, 201]).toContain(r.status);
  checkDeal = await detail(id1);
  roadmapDeal = await detail(d2.json.deal.id);
  const rr = await c.call(runRoute.GET, "GET", `/api/runs/${r.json.run.id}`, { params: { id: r.json.run.id } });
  run = rr.json;
  const pl = checkDeal.documents.find((d) => d.docType === "PACKING_LIST" && !d.superseded)!;
  plDoc = (await c.call(docRoute.GET, "GET", `/api/documents/${pl.id}`, { params: { versionId: pl.id } })).json;
}, 60_000);

async function render(node: (h: H) => ReactElement): Promise<string> {
  const React = await import("react");
  const h = React.createElement as unknown as H;
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { I18nProvider } = await import("@/lib/i18n");
  const { ToastProvider } = await import("@/components/ui/Toast");
  return renderToStaticMarkup(h(I18nProvider, { initialLang: "ru" }, h(ToastProvider, null, node(h))));
}
type H = (type: unknown, props?: unknown, ...children: unknown[]) => ReactElement;
const noop = () => {};

describe("deal workspace renders with demo data", () => {
  it("overview of the check demo: deadlines, LC terms with sources, required docs, roadmap", async () => {
    const { OverviewTab } = await import("./OverviewTab");
    const html = await render((h) => h(OverviewTab, { detail: checkDeal, today: "2026-11-19", onChanged: noop, onUpload: noop, onTaskUpdated: noop }));
    expect(html).toContain("Сроки по аккредитиву");
    expect(html).toContain("Условия аккредитива");
    expect(html).toContain("источник");
    expect(html).toContain("Документы по LC");
    expect(html).toContain("Роадмап");
  });

  it("overview of the roadmap demo shows hard deadlines", async () => {
    const { OverviewTab } = await import("./OverviewTab");
    const html = await render((h) => h(OverviewTab, { detail: roadmapDeal, today: "2026-12-19", onChanged: noop, onUpload: noop, onTaskUpdated: noop }));
    expect(roadmapDeal.tasks.length).toBeGreaterThan(0);
    expect(html).toContain("Жёсткий срок");
  });

  it("documents tab lists versions and coverage", async () => {
    const { DocumentsTab } = await import("./DocumentsTab");
    const html = await render((h) => h(DocumentsTab, { detail: checkDeal, presetDocType: "auto", onChanged: noop }));
    expect(html).toContain("PL-01");
    expect(html).toContain("Новая версия");
    // complete kit: no upload zone and no «4 из 4» card — one check in the list header and one upload button
    expect(html).toContain("Все по LC: 4 из 4");
    expect(html).toContain("Загрузить документ");
    expect(html).not.toContain("Документы по LC:");
  });

  it("check report shows the rule 10 finding like spec p.17", async () => {
    const { RunView } = await import("./CheckTab");
    const html = await render((h) => h(RunView, { run: run.run, diff: run.diff, detail: checkDeal, checking: false, onCheck: noop }));
    expect(html).toContain("Правило 10");
    expect(html).toContain("Открыть источник");
    expect(html).toContain("Что это означает");
    expect(html).toContain("Расхождение");
    expect(html).toContain("Отчёт для печати");
    expect(html).toContain(run.run.result!.finalLine.slice(0, 20));
  });

  it("facts panel of PL v1 shows the 99 per carton line", async () => {
    const { FactsPanel } = await import("./FactsPanel");
    const html = await render((h) => h(FactsPanel, { facts: plDoc.facts, history: plDoc.history, onFactUpdated: noop }));
    expect(html).toContain("Штук в коробке");
    expect(html).toContain("99");
  });

  it("readiness meter: LC, documents, a run with an open discrepancy", async () => {
    const { Readiness } = await import("./Readiness");
    const html = await render((h) => h(Readiness, { detail: checkDeal, onGo: noop }));
    expect(html).toContain("Готовность к подаче");
    expect(html).toContain("Открыто: ");
    const fresh = await render((h) => h(Readiness, { detail: roadmapDeal, onGo: noop }));
    expect(fresh).toContain("Не запускалась");
  });

  it("documents tab offers the builder for missing documents", async () => {
    const { DocumentsTab } = await import("./DocumentsTab");
    const html = await render((h) => h(DocumentsTab, { detail: roadmapDeal, presetDocType: "auto", onChanged: noop }));
    expect(html).toContain("Собрать в конструкторе");
    expect(html).toContain("builder?type=PACKING_LIST");
  });

  it("closed findings since the previous run are shown in a lime callout", async () => {
    const { RunView } = await import("./CheckTab");
    const closed = run.run.result!.findings.filter((f) => f.status === "discrepancy").slice(0, 1);
    const diff = { closed, opened: [], unchanged: [] };
    const html = await render((h) => h(RunView, { run: run.run, diff, detail: checkDeal, checking: false, onCheck: noop }));
    expect(html).toContain("Исправлено с прошлой проверки: 1");
  });
});
