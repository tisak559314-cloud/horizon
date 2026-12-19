import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { computeDelayScenario, PDF_EXAMPLE_SCENARIO, RULE_CATALOG } from "@/lib/engine";
import { dictionaries } from "@/lib/i18n/dict";
import { tools } from "@/lib/i18n/dict/tools";
import { toDraftInput, emptyForm, formFromInput, kitInputs, parseBuilderParam, DRAFT_TYPES, SECTIONS } from "./builder";
import { chatIntent, mockAnswer, parseChatContext } from "@/lib/ai/chat";
import { toScenarioInput, type FormState } from "./calc";
import { chartDays, chatPayload, codeAfter, fmtIsoDate, money, tidyNote, packagesTotals, paperNum, paperValue, parseNum, parseStoredChat, emptyPackageRow, THIN } from "./format";
import { parseMarkdownLight, parseInline } from "./markdown";
import { quantityTolerance } from "./PackagesEditor";

const ids = () => {
  let i = 0;
  return () => ++i;
};

describe("paper numbers (printable drafts)", () => {
  const sp = (x: string) => x.replace(/(\d) (?=\d)/g, "$1" + THIN);
  it("lines and totals share one style: thin-space thousands, decimals only where meaningful", () => {
    expect(paperNum(60000)).toBe(sp("60 000"));
    expect(paperNum(19500)).toBe(sp("19 500"));
    expect(paperNum(19500.5)).toBe(sp("19 500.5"));
    expect(paperNum(5, true)).toBe("5.00");
    expect(paperNum(500000, true)).toBe(sp("500 000.00"));
    expect(paperValue("21 000.00 KG")).toBe(sp("21 000 KG"));
    expect(paperValue("12 000.50 KG")).toBe(sp("12 000.5 KG"));
    expect(paperValue("1 000 CTN")).toBe(sp("1 000 CTN"));
    expect(paperValue("100 000 PCS")).toBe(sp("100 000 PCS"));
    expect(paperValue("USD 500 000.00")).toBe(sp("USD 500 000.00"));
    expect(paperValue("USD 499 995")).toBe(sp("USD 499 995.00"));
  });
  it("never changes the number itself and leaves references alone", () => {
    expect(paperValue("99 000 PCS")).toBe(sp("99 000 PCS"));
    expect(paperValue("LC-2026-001")).toBe("LC-2026-001");
    expect(paperValue("INV-045 / 1-1000")).toBe("INV-045 / 1-1000");
  });
});

describe("parseNum", () => {
  it("reads numbers the way people type them", () => {
    expect(parseNum("350 000")).toBe(350000);
    expect(parseNum("350 000")).toBe(350000);
    expect(parseNum("3 452,05")).toBe(3452.05);
    expect(parseNum("3,452.05")).toBe(3452.05);
    expect(parseNum("1.000,50")).toBe(1000.5);
    expect(parseNum("12,5")).toBe(12.5);
    expect(parseNum("12.5")).toBe(12.5);
    expect(parseNum("100,000")).toBe(100000);
  });
  it("never guesses on junk", () => {
    expect(parseNum("")).toBeNull();
    expect(parseNum("abc")).toBeNull();
    expect(parseNum("-5")).toBeNull();
    expect(parseNum("1,2,3")).toBeNull();
  });
});

describe("money", () => {
  it("formats like the spec", () => {
    const sp = (s: string) => s.replace(/\u00a0/g, " ");
    expect(sp(money(3452.05, "USD", "ru"))).toBe("3 452,05 USD");
    expect(sp(money(500000, "USD", "ru", { sign: true }))).toBe("+ 500 000 USD");
    expect(sp(money(-350000, "USD", "ru"))).toBe("− 350 000 USD");
    expect(sp(money(1320000, "UZS", "ru"))).toBe("1 320 000 UZS");
    expect(sp(money(4095.2, "USD", "en"))).toBe("4,095.20 USD");
    expect(money(null, "USD")).toBe("—");
  });
  it("engine dollars and plural notes are re-rendered", () => {
    const sp = (s: string) => s.replace(/\u00a0/g, " ");
    expect(sp(codeAfter("$350 000 × 12% × 30 / 365 = $3 452,05"))).toBe("350 000 USD × 12% × 30 / 365 = 3 452,05 USD");
    expect(sp(codeAfter("−$40 000"))).toBe("−40 000 USD");
    expect(tidyNote("LC требует 3 оригинал(а) счёта.")).toBe("LC требует 3 оригинала счёта.");
    expect(tidyNote("LC требует 5 оригинал(а) счёта.")).toBe("LC требует 5 оригиналов счёта.");
    expect(tidyNote("The LC requires 1 original(s) of the invoice.")).toBe("The LC requires 1 original of the invoice.");
  });
  it("dates", () => {
    expect(fmtIsoDate("2026-11-20")).toBe("20.11.2026");
    expect(fmtIsoDate(null)).toBe("—");
  });
});

describe("packing totals", () => {
  it("1 000 × 99 stays 99 000 (never corrected)", () => {
    const t = packagesTotals([{ ...emptyPackageRow(), cartons: "1 000", pcsPerCarton: "99" }]);
    expect(t).toMatchObject({ complete: 1, incomplete: 0, cartons: 1000, quantity: 99000, net: null, gross: null });
  });
  it("sums rows and weights only when every row has them", () => {
    const t = packagesTotals([
      { ...emptyPackageRow(), cartons: "600", pcsPerCarton: "100", netWeightKg: "10 000", grossWeightKg: "12 000" },
      { ...emptyPackageRow(), cartons: "400", pcsPerCarton: "100", netWeightKg: "7 000", grossWeightKg: "" },
      { ...emptyPackageRow(), cartons: "5", pcsPerCarton: "" },
    ]);
    expect(t.quantity).toBe(100000);
    expect(t.cartons).toBe(1000);
    expect(t.net).toBe(17000);
    expect(t.gross).toBeNull();
    expect(t.incomplete).toBe(1);
  });
  it("tolerance: 'about' = ±10% (UCP 30a), explicit wins", () => {
    expect(quantityTolerance("about", null)).toEqual({ plus: 10, minus: 10 });
    expect(quantityTolerance("exact", { plus: 5, minus: 5 })).toEqual({ plus: 5, minus: 5 });
    expect(quantityTolerance("exact", null)).toBeNull();
  });
});

describe("builder form → DraftInput", () => {
  it("packing list sends rows as numbers and drops empty fields", () => {
    const f = emptyForm(ids());
    f.docNumber = "PL-02";
    f.docDate = "2026-11-19";
    f.invoiceNumber = "INV-045";
    f.packages = [{ id: 1, ...emptyPackageRow(), cartons: "1 000", pcsPerCarton: "100", grossWeightKg: "21 000" }];
    f.netWeightKg = "19 500";
    f.quantity = "5"; // not a PL field — must not be sent
    const { input, errors } = toDraftInput("PACKING_LIST", f);
    expect(errors).toEqual({});
    expect(input).toEqual({
      docNumber: "PL-02",
      docDate: "2026-11-19",
      invoiceNumber: "INV-045",
      packages: [{ description: null, cartons: 1000, pcsPerCarton: 100, netWeightKg: null, grossWeightKg: 21000 }],
      netWeightKg: 19500,
    });
  });
  it("an empty packing list is blocked: rows and both weights are required", () => {
    const f = emptyForm(ids());
    expect(toDraftInput("PACKING_LIST", f).errors).toEqual({ packages: "rowsRequired", netWeightKg: "required", grossWeightKg: "required" });
    expect(toDraftInput("CMR_INSTRUCTIONS", f).errors).toEqual({ packages: "rowsRequired", grossWeightKg: "required" });
    // weights in every row count as filled
    f.packages = [{ id: 1, ...emptyPackageRow(), cartons: "10", pcsPerCarton: "5", netWeightKg: "9", grossWeightKg: "10" }];
    expect(toDraftInput("PACKING_LIST", f).errors).toEqual({});
    expect(toDraftInput("COVER_LETTER", emptyForm(ids())).errors).toEqual({});
  });
  it("invoice requires quantity and price; bad rows are reported, not fixed", () => {
    const f = emptyForm(ids());
    expect(toDraftInput("INVOICE", f).errors).toEqual({ quantity: "required", unitPrice: "required" });
    f.packages = [{ id: 1, ...emptyPackageRow(), cartons: "10.5", pcsPerCarton: "100" }];
    expect(toDraftInput("PACKING_LIST", f).errors).toMatchObject({ "packages.0": "row" });
  });
  it("round-trips a saved draft input", () => {
    const f = formFromInput({ docNumber: "INV-046", quantity: 100000, unitPrice: 2.5, packages: [{ cartons: 1000, pcsPerCarton: 99 }] }, ids());
    expect(f.quantity).toBe("100 000"); // AI-11: comes back as typed, not as raw "100000"
    expect(f.packages[0].pcsPerCarton).toBe("99");
    expect(toDraftInput("INVOICE", f).input).toEqual({ docNumber: "INV-046", quantity: 100000, unitPrice: 2.5 });
  });
  it("every draft type has sections", () => {
    for (const t of DRAFT_TYPES) expect(SECTIONS[t].length).toBeGreaterThan(1);
  });
});

describe("whole set (one form → five drafts)", () => {
  it("?type= opens a document or the whole set; junk is ignored", () => {
    expect(parseBuilderParam("PACKING_LIST")).toBe("PACKING_LIST");
    expect(parseBuilderParam("cmr_instructions")).toBe("CMR_INSTRUCTIONS");
    expect(parseBuilderParam(["SET"])).toBe("SET");
    expect(parseBuilderParam("all")).toBe("SET");
    expect(parseBuilderParam("LC")).toBeNull();
    expect(parseBuilderParam(undefined)).toBeNull();
  });
  it("the same numbers go into every document; the invoice gets the invoice number", () => {
    const f = emptyForm(ids());
    f.invoiceNumber = "INV-046";
    f.docDate = "2026-11-19";
    f.quantity = "100000";
    f.unitPrice = "5";
    f.packages = [{ id: 1, ...emptyPackageRow(), cartons: "1000", pcsPerCarton: "99", grossWeightKg: "21000" }];
    f.netWeightKg = "19500";
    f.shipmentDate = "2026-11-18";
    f.vehicleNumber = "01 A 777 BC";
    f.notes = "not for documents";
    const { inputs, errors } = kitInputs(f);
    expect(errors).toEqual({});
    expect(inputs.INVOICE).toEqual({ docNumber: "INV-046", docDate: "2026-11-19", quantity: 100000, unitPrice: 5 });
    expect(inputs.PACKING_LIST.invoiceNumber).toBe("INV-046");
    expect(inputs.PACKING_LIST.docNumber).toBeUndefined();
    expect(inputs.PACKING_LIST.packages).toEqual([{ description: null, cartons: 1000, pcsPerCarton: 99, netWeightKg: null, grossWeightKg: 21000 }]); // 99 stays 99
    expect(inputs.CMR_INSTRUCTIONS).toMatchObject({ shipmentDate: "2026-11-18", vehicleNumber: "01 A 777 BC", invoiceNumber: "INV-046" });
    expect(inputs.COVER_LETTER).toMatchObject({ quantity: 100000, unitPrice: 5, invoiceNumber: "INV-046" });
    for (const dt of DRAFT_TYPES) expect(inputs[dt].notes).toBeUndefined();
  });
  it("errors of all five documents are merged", () => {
    expect(kitInputs(emptyForm(ids())).errors).toEqual({ quantity: "required", unitPrice: "required", packages: "rowsRequired", netWeightKg: "required", grossWeightKg: "required" });
  });
});

describe("chat demo answer (no API key)", () => {
  const ctx = [
    "DEAL: LC-2026-001 · Berlin Fashion GmbH | mode=roadmap | bank=KDB (nominated) | transport=road | today=19.12.2026",
    "LC LC-2026-001 (confirmed by user): USD 500000; applicant=Berlin Fashion GmbH; beneficiary=Azam Textile LLC; goods=100% COTTON T-SHIRTS; qty=100000 PCS; latestShipment=29.12.2026; presentationDays=10; expiry=18.01.2027 TASHKENT; rules=UCP",
    "REQUIRED DOCUMENTS:",
    "- Коммерческий счёт: SIGNED COMMERCIAL INVOICE",
    "DEADLINES: 29.12 + 10 дн. = 08.01 → подать до пт 08.01",
    "UPLOADED DOCUMENTS: PL-01 v1 (Упаковочный лист)",
    "MISSING REQUIRED DOCUMENTS: Коммерческий счёт, Накладная CMR",
    "LATEST CHECK (2026-12-18): ok=20, discrepancy=1, needs_review=0, not_applicable=2",
    "- [discrepancy] rule 10: Разница в 1 000 шт. — По строкам 99 000, в итоге 100 000 | action: Запросите ведомость склада",
    "FINAL LINE: Открытые замечания: расхождений — 1.",
    "OPEN TASKS:",
    "- Последний день отгрузки — 29.12.2026 (10 days) [hard deadline]",
    "- Подать документы в банк — 08.01.2027 (20 days) [hard deadline]",
  ].join("\n");
  const ask = (q: string, lang: "ru" | "uz" | "en" = "ru") => mockAnswer(ctx, [{ role: "user", content: q }], lang);

  it("reads the server context", () => {
    const c = parseChatContext(ctx);
    expect(c.structured).toBe(true);
    expect(c.missing).toEqual(["Коммерческий счёт", "Накладная CMR"]);
    expect(c.findings).toHaveLength(1);
    expect(c.findings[0]).toMatchObject({ rule: "10", status: "discrepancy", action: "Запросите ведомость склада" });
    expect(c.tasks[1]).toMatchObject({ date: "08.01.2027", days: 20, hard: true });
  });
  it("the three starter questions in three languages", () => {
    expect(chatIntent("Что ещё нужно подготовить?")).toBe("prepare");
    expect(chatIntent("Успеваем ли подать документы?")).toBe("deadline");
    expect(chatIntent("Объясни расхождения")).toBe("findings");
    expect(chatIntent("Yana nimani tayyorlash kerak?")).toBe("prepare");
    expect(chatIntent("Hujjatlarni oʻz vaqtida topshira olamizmi?")).toBe("deadline");
    expect(chatIntent("Explain the discrepancies")).toBe("findings");
    expect(chatIntent("Привет")).toBe("summary");
  });
  it("answers in plain words, not key=value lines", () => {
    const a = ask("Что ещё нужно подготовить?");
    expect(a).toContain("Не хватает документов: 2");
    expect(a).toContain("29.12.2026 — Последний день отгрузки (через 10 дн.)");
    expect(a).not.toMatch(/\w+=\S/);
    const d = ask("Успеваем ли подать документы?");
    expect(d).toContain("Да, время есть");
    expect(d).toContain("08.01.2027 — Подать документы в банк");
    const f = ask("Объясни расхождения");
    expect(f).toContain("Разница в 1 000 шт.");
    expect(f).toContain("Запросите ведомость склада");
    expect(f).toMatch(/принимает банк/);
    expect(ask("Hello", "en")).toMatch(/Claude API key/);
  });
  it("an expired LC is reported as too late", () => {
    const old = ctx.replace("expiry=18.01.2027", "expiry=04.12.2026");
    expect(mockAnswer(old, [{ role: "user", content: "Успеваем ли подать документы?" }], "ru")).toContain("По датам уже поздно");
  });
});

describe("calculator form → engine (spec p.10–12)", () => {
  const ex = PDF_EXAMPLE_SCENARIO;
  const form: FormState = {
    currency: "USD",
    openingBalance: "20 000",
    expectedReceipt: "500 000",
    delayDays: "30",
    loanToRepay: "350 000",
    loanRatePct: "12",
    loanExtensionAllowed: true,
    payments: ex.payments.map((p, i) => ({ id: i, label: p.label, day: String(p.day), amount: String(p.amount) })),
    bridgeRatePct: "18",
    basis: 365,
    extraCosts: [{ id: 9, label: "Повторное оформление и доставка", amount: "150" }],
  };
  it("nothing is computed until receipt and delay are entered", () => {
    expect(toScenarioInput({ ...form, delayDays: "" }, String, String)).toBeNull();
    expect(toScenarioInput({ ...form, expectedReceipt: "" }, String, String)).toBeNull();
  });
  it("the guide example gives $4 095,20 and $105 904,80", () => {
    const input = toScenarioInput(form, String, String)!;
    expect(input).toEqual(ex);
    const r = computeDelayScenario(input, "ru");
    expect(r.loanExtraInterest).toBe(3452.05);
    expect(r.bridgeLoan?.interest).toBe(493.15);
    expect(r.totalExtraCost).toBe(4095.2);
    expect(r.balanceAfterCosts).toBe(105904.8);
    expect(r.delayed.shortfall).toBe(40000);
  });
  it("chart days include the current delay", () => {
    expect(chartDays(30)).toEqual([5, 10, 20, 30, 45, 60]);
    expect(chartDays(25)).toEqual([5, 10, 20, 25, 30, 45, 60]);
  });
});

describe("markdown-light", () => {
  it("paragraphs, bullets (incl. •), numbered lists, bold", () => {
    const b = parseMarkdownLight("Привет, **мир**!\nвторая строка\n\n- один\n- два\n• три\n\n1. первый\n2. второй\n### Итог");
    expect(b.map((x) => x.kind)).toEqual(["p", "ul", "ol", "h"]);
    expect(b[0]).toMatchObject({ kind: "p", lines: [[{ text: "Привет, " }, { text: "мир", bold: true }, { text: "!" }], [{ text: "вторая строка" }]] });
    expect(b[1]).toMatchObject({ kind: "ul", items: [[{ text: "один" }], [{ text: "два" }], [{ text: "три" }]] });
    expect(b[2]).toMatchObject({ kind: "ol", start: 1 });
  });
  it("an unclosed ** while streaming stays plain text", () => {
    expect(parseInline("a **b")).toEqual([{ text: "a **b", bold: false }]);
  });
});

describe("chat history", () => {
  it("payload drops empty messages and keeps the last 40", () => {
    const msgs = Array.from({ length: 45 }, (_, i) => ({ role: (i % 2 ? "assistant" : "user") as "user" | "assistant", content: `m${i}` }));
    msgs.push({ role: "assistant", content: "" });
    const p = chatPayload(msgs);
    expect(p).toHaveLength(40);
    expect(p[p.length - 1].content).toBe("m44");
  });
  it("stored history is validated", () => {
    expect(parseStoredChat("not json")).toEqual([]);
    expect(parseStoredChat(JSON.stringify([{ role: "user", content: "hi" }, { role: "system", content: "x" }, 5]))).toEqual([{ role: "user", content: "hi" }]);
  });
});

describe("rules catalog groups", () => {
  it("has rules 01–18", () => {
    expect(RULE_CATALOG.map((r) => r.code)).toEqual(Array.from({ length: 18 }, (_, i) => String(i + 1).padStart(2, "0")));
  });
});

describe("i18n (tools)", () => {
  const langs = ["ru", "uz", "en"] as const;
  it("ru / uz / en have the same keys, none empty", () => {
    const ru = Object.keys(tools.ru).sort();
    for (const l of langs) {
      expect(Object.keys(tools[l]).sort()).toEqual(ru);
      for (const [k, v] of Object.entries(tools[l])) expect(v.trim(), `${l}:${k}`).not.toBe("");
    }
  });
  it("placeholders match across languages", () => {
    const vars = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(",");
    for (const k of Object.keys(tools.ru)) for (const l of langs) expect(vars(tools[l][k]), `${l}:${k}`).toBe(vars(tools.ru[k]));
  });
  it("every literal and templated key used in TOOLS files exists in all languages", () => {
    const dir = path.resolve(__dirname);
    const keys = new Set<string>();
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".tsx"))) {
      const src = fs.readFileSync(path.join(dir, f), "utf8");
      for (const m of src.matchAll(/\bt\(\s*"([a-zA-Z0-9_.]+)"/g)) keys.add(m[1]);
      for (const m of src.matchAll(/key:\s*"(tools\.[a-zA-Z0-9_.]+)"/g)) keys.add(m[1]);
    }
    for (const dt of DRAFT_TYPES) for (const p of ["tools.b.type.", "tools.b.typeDesc.", "tools.b.numberPh."]) keys.add(p + dt);
    for (const e of ["number", "integer", "required", "date", "row"]) keys.add(`tools.b.err.${e}`);
    for (const q of ["about", "maximum", "minimum"]) keys.add(`tools.lc.q.${q}`);
    for (const s of ["ok", "discrepancy", "needs_review", "not_applicable"]) keys.add(`tools.rules.status.${s}`);
    for (const u of ["14b", "14c", "29", "30"]) for (const p of ["art", "title", "text"]) keys.add(`tools.rules.ucp.${u}.${p}`);
    for (const k of ["1", "2", "3", "4"]) keys.add(`tools.rules.limit.${k}`);
    const missing = [...keys].filter((k) => langs.some((l) => !dictionaries[l][k]));
    expect(missing).toEqual([]);
    expect(keys.size).toBeGreaterThan(200);
  });
});

describe("builder pre-check in user words", async () => {
  const { precheckView } = await import("./precheck");
  const { splitAction, parseInline } = await import("./markdown");
  const { translate } = await import("@/lib/i18n");
  const t = (k: string, v?: Record<string, string | number>) => translate("ru", k, v);
  const docs = [
    { docType: "CERT_ORIGIN", label: "UZ-CO-2026-0457", superseded: false },
    { docType: "PACKING_LIST", label: "PL-01", superseded: false },
    { docType: "LC", label: "LC-2026-001", superseded: false },
  ] as unknown as Parameters<typeof precheckView>[1];
  it("splits own and other documents, rewrites missing fields, drops engine noise", () => {
    const v = precheckView(
      {
        docType: "INVOICE",
        number: "INV-046",
        warnings: [
          "INV-045 вместо INV-046: В UZ-CO-2026-0457 v1 указан номер «INV-045», а счёт — «INV-046». Ведущие нули и символы сравниваются точно.",
          "Разница в 1 000 шт.: По строкам: 1 000 CTN × 99 PCS = 99 000 шт., а в итоге листа указано 100 000 PCS (−1 000).",
          "INV-046: проверьте заверение: Нужна сверка поля «подпись» в INV-046 v2: значение не прочитано надёжно или отсутствует. Окончательный вывод не делается до подтверждения. Наличие рисунка подписи не подтверждает полномочия подписанта.",
        ],
      },
      docs,
      t,
    );
    expect(v.own.map((x) => x.text)).toEqual([t("tools.pc.sign")]);
    expect(v.other).toHaveLength(2);
    expect(v.other[0].text).not.toContain("Ведущие нули");
    expect(v.other[0].text).not.toMatch(/ v1\b/);
    expect(v.other[0].tone).toBe("bad");
  });
  it("an empty packing list says what is missing, once, without internal labels", () => {
    const w = "Нужна сверка поля: Нужна сверка поля «число коробок в строке» в PL-DRAFT v2: значение не прочитано надёжно или отсутствует. Окончательный вывод не делается до подтверждения.";
    const v = precheckView({ docType: "PACKING_LIST", number: null, warnings: [w, w] }, docs, t);
    expect(v.own).toHaveLength(1);
    expect(v.own[0].text).toBe("Не указано: число коробок в строке. Заполните в форме и соберите документ заново.");
    expect(v.own[0].text).not.toContain("PL-DRAFT");
  });
  it("chat: «Что сделать:» is split into an action box", () => {
    const sp = splitAction(parseInline("Разница в 1 000 шт. **Что сделать:** Запросите ведомость склада."));
    expect(sp?.label).toBe("Что сделать:");
    expect(sp?.after.map((x) => x.text).join("")).toBe("Запросите ведомость склада.");
    expect(splitAction(parseInline("Просто текст"))).toBeNull();
  });
  it("dates are typed as dd.mm.yyyy", async () => {
    const { maskDmy, dmyToIso } = await import("./format");
    expect(maskDmy("20112026")).toBe("20.11.2026");
    expect(maskDmy("2011")).toBe("20.11");
    expect(dmyToIso("20.11.2026")).toBe("2026-11-20");
    expect(dmyToIso("31.02.2026")).toBeNull();
  });
});
