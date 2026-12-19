/** Server-render smoke tests for the TOOLS UI (no browser): markup contains the computed numbers and texts. */
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { computeDelayScenario, PDF_EXAMPLE_SCENARIO } from "@/lib/engine";
import { buildDraftTemplate } from "@/lib/ai/drafts";
import { referenceTerms } from "@/lib/fixtures/lc2026001";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {} }),
  usePathname: () => "/calculator",
  useSearchParams: () => new URLSearchParams(),
}));

// loose createElement: only the rendered markup is checked
const h = React.createElement as unknown as (type: unknown, props?: unknown, ...children: unknown[]) => React.ReactElement;

async function render(el: React.ReactElement, lang: "ru" | "uz" | "en" = "ru") {
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { I18nProvider } = await import("@/lib/i18n");
  const { ToastProvider } = await import("@/components/ui/Toast");
  return renderToStaticMarkup(h(I18nProvider, { initialLang: lang }, h(ToastProvider, null, el)));
}

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&nbsp;| | /g, " ").replace(/\s+/g, " ");

describe("TOOLS render", () => {
  it("calculator starts empty (no invented values)", async () => {
    const { CalculatorView } = await import("./CalculatorView");
    const html = await render(h(CalculatorView));
    expect(html).toContain("Калькулятор задержки оплаты");
    expect(html).toContain("Заполнить примером");
    expect(html).toContain("Введите выручку и дни задержки");
    expect(html).not.toMatch(/value="\d/);
  });

  it("costs prefill only the LC amount", async () => {
    const { DelayCalculator } = await import("./DelayCalculator");
    const html = await render(h(DelayCalculator, { initialReceipt: 500000, currency: "USD" }));
    expect(html.match(/value="[^"]+"/g)?.map((v) => v.replace(/ /g, " "))).toEqual(['value="500 000"']);
    expect(html).toContain("Заполнить примером");
  });

  it("results for the guide example: rows, formulas, total, bars, savings", async () => {
    const { DelayResults } = await import("./DelayCalculator");
    const { money } = await import("./format");
    const r = computeDelayScenario(PDF_EXAMPLE_SCENARIO, "ru");
    const m = (n: number | null | undefined, sign = false) => money(n, "USD", "ru", { sign });
    const html = text(await render(h(DelayResults, { input: PDF_EXAMPLE_SCENARIO, r, m, lang: "ru", savingTo: "10", setSavingTo: () => {} })));
    expect(html).toContain("Оплата вовремя");
    expect(html).toContain("Задержка 30 дн.");
    expect(html).toContain("Дефицит 40 000 USD");
    expect(html).toContain("350 000 USD × 12% × 30 / 365 = 3 452,05 USD");
    expect(html).toContain("40 000 USD × 18% × 25 / 365 = 493,15 USD");
    expect(html).toContain("3 452,05 USD + 493,15 USD + 150 USD = 4 095,20 USD");
    expect(html).toContain("110 000 USD − 4 095,20 USD = 105 904,80 USD");
    expect(html).toContain("4 095,20 USD");
    expect(html).toContain("105 904,80 USD");
    expect(html).toContain("6 904,11 USD"); // 60 days bar
    expect(html).toContain("2 301,37 USD"); // 30 → 10 days saving
    expect(html).not.toContain("не хватает"); // extension allowed → no day-0 warning
  });

  it("no-extension warning shows the day-0 shortfall", async () => {
    const { DelayResults } = await import("./DelayCalculator");
    const { money } = await import("./format");
    const input = { ...PDF_EXAMPLE_SCENARIO, loanExtensionAllowed: false };
    const r = computeDelayScenario(input, "ru");
    const html = text(await render(h(DelayResults, { input, r, m: (n: number) => money(n, "USD", "ru"), lang: "ru", savingTo: "", setSavingTo: () => {} })));
    expect(html).toContain("не хватает 330 000 USD");
  });

  it("packing editor shows 99 000 in red against the LC's 100 000", async () => {
    const { PackagesEditor } = await import("./PackagesEditor");
    const html = await render(
      h(PackagesEditor, {
        rows: [{ id: 1, description: "", cartons: "1000", pcsPerCarton: "99", netWeightKg: "", grossWeightKg: "" }],
        onChange: () => {},
        newId: () => 2,
        lcQuantity: 100000,
        lcQualifier: "exact",
        lcTolerancePct: null,
        unit: "PCS",
      }),
    );
    const s = text(html);
    expect(s).toContain("1 000 × 99 = 99 000 PCS");
    expect(s).toContain("На 1 000 PCS меньше, чем в LC (100 000 PCS)");
    expect(html).toContain("bg-red-soft");
  });

  it("draft paper renders the packing list from the LC terms", async () => {
    const { DraftPaper } = await import("./DraftPaper");
    const d = buildDraftTemplate("PACKING_LIST", referenceTerms(), { docNumber: "PL-02", docDate: "2026-11-19", invoiceNumber: "INV-045", packages: [{ cartons: 1000, pcsPerCarton: 100, grossWeightKg: 21000, netWeightKg: 19500 }] }, "ru");
    const html = text(await render(h(DraftPaper, { draft: d })));
    expect(html).toContain("No. PL-02 dated 19.11.2026");
    expect(html).toContain("100 000");
    expect(html).toContain("INV-045");
    expect(html).toContain(referenceTerms().goodsDescription!.slice(0, 20));
  });

  it("rules catalog lists 01–18, statuses, UCP and limits", async () => {
    const { RulesCatalog } = await import("./RulesCatalog");
    const html = text(await render(h(RulesCatalog), "en"));
    expect(html).toContain("Checks catalog 01–18");
    expect(html).toContain("Documents and parties");
    expect(html).toContain("Critical");
    expect(html).toContain("Art. 14(b)");
    expect(html).toContain("Limits of responsibility");
    for (const c of ["01", "09", "10", "18"]) expect(html).toContain(` ${c} `);
  });
});

describe("builder render", () => {
  const detail = () => {
    const terms = referenceTerms();
    return {
      deal: { id: "d1", orgId: "o", title: "LC-2026-001 · Berlin Fashion GmbH", mode: "check", lcNumber: terms.lcNumber, reportLanguage: "ru", transportMode: "road", bankName: "KDB", bankRole: "nominated", plannedPresentationDate: null, plannedShipmentDate: null, timezone: "Asia/Tashkent", createdAt: "2026-11-01T00:00:00Z", createdBy: null },
      lc: null,
      effectiveTerms: terms,
      amendments: [],
      documents: [{ id: "v1", dealId: "d1", docType: "INVOICE", documentKey: "k", label: "INV-045", version: 1, previousVersionId: null, filename: "inv.pdf", mimeType: "application/pdf", sizeBytes: 1, sha256: "", pages: 1, issuer: null, source: "seed", status: "ready", statusMessage: null, extractor: "seed", superseded: false, createdAt: "", createdBy: null }],
      tasks: [],
      deadlines: null,
      latestRun: null,
      drafts: [],
      ai: { enabled: false, model: "x", reason: "mock" },
    };
  };

  it("step 1 lists the five documents", async () => {
    const { Builder } = await import("./DocumentBuilder");
    const d = detail();
    const html = text(await render(h(Builder, { detail: d, terms: d.effectiveTerms, dealId: "d1", reload: async () => {} })));
    for (const s of ["Инвойс", "Упаковочный лист", "Заявка на сертификат происхождения", "Инструкция для CMR", "Сопроводительное письмо в банк", "Пока ничего не собрано"]) expect(html).toContain(s);
  });

  it.each(["INVOICE", "PACKING_LIST", "CERT_ORIGIN_APPLICATION", "CMR_INSTRUCTIONS", "COVER_LETTER"])("step 2 form renders for %s with LC data read-only", async (type) => {
    const { Builder } = await import("./DocumentBuilder");
    const d = detail();
    const html = text(await render(h(Builder, { detail: d, terms: d.effectiveTerms, dealId: "d1", reload: async () => {}, initialType: type })));
    expect(html).toContain("Из аккредитива");
    expect(html).toContain(d.effectiveTerms.goodsDescription!.slice(0, 20));
    expect(html).toContain("Собрать документ");
    if (type === "PACKING_LIST") expect(html).toContain("Добавить строку");
    if (type === "INVOICE") expect(html).toContain("Как в LC: 100 000 PCS");
    if (type === "CMR_INSTRUCTIONS") expect(html).toContain("Номер машины");
    if (type !== "INVOICE") expect(html).toContain("INV-045"); // ready-made invoice reference chip
  });
});

describe("chat render", () => {
  it("welcome: three equal white questions inside the deal tabs, note under the chat", async () => {
    const { DealChat } = await import("./DealChat");
    const html = await render(h(DealChat, { dealId: "d1" }));
    const s = text(html);
    expect(s).toContain("ИИ-чат по сделке");
    expect(s).toContain("ИИ объясняет, решение принимает банк");
    // DRD-11: no check yet → no «Объясни расхождения»
    expect(html).not.toContain("Объясни расхождения");
    const order = ["Что ещё нужно подготовить?", "Успеваем ли подать документы?", "Что сделать на этой неделе?"].map((q) => html.indexOf(q));
    expect(order.every((i) => i > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(html.slice(0, order[0])).toMatch(/class="chip[^"]*"[^>]*>[^<]*$/);
    expect(html).not.toContain("btn-dark");
    expect(html).toContain('id="deal-tab-chat" aria-selected="true"');
    expect(html).toContain('id="chat-input"');
  });
});
