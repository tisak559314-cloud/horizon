import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { countdownTone, daysBetween, fileMatchesAccept, fileSize, initials, noBreakRefs, safeNext, tashkentToday } from "./utils";
import { common } from "@/lib/i18n/dict/common";
import { shell } from "@/lib/i18n/dict/shell";
import { dictionaries } from "@/lib/i18n/dict";
import { fmtDate, translate } from "@/lib/i18n";
import { SHIPPING_DOC_TYPES } from "@/lib/types";
import { dayBucket, parseDeadlineNotice, sortDealsByDeadline, tashkentParts, upcomingDeadlines } from "@/components/shell/format";
import { notificationHref } from "@/components/shell/NotificationsProvider";
import { urlBase64ToUint8Array } from "@/components/shell/push";

describe("countdown", () => {
  it("computes calendar days without timezone shifts", () => {
    expect(daysBetween("2026-11-10", "2026-11-20")).toBe(10);
    expect(daysBetween("2026-11-20", "2026-11-18")).toBe(-2);
    expect(daysBetween("2026-12-31", "2027-01-01")).toBe(1);
    expect(daysBetween("2026-03-28", "2026-03-30")).toBe(2); // DST weekend elsewhere
    expect(Number.isNaN(daysBetween("bad", "2026-01-01"))).toBe(true);
  });
  it("colours by days left: mint >10, amber 4–10, red 0–3, black overdue", () => {
    expect(countdownTone(11)).toBe("ok");
    expect(countdownTone(10)).toBe("warn");
    expect(countdownTone(4)).toBe("warn");
    expect(countdownTone(3)).toBe("bad");
    expect(countdownTone(0)).toBe("bad");
    expect(countdownTone(-1)).toBe("overdue");
  });
  it("uses Tashkent (UTC+5) for today", () => {
    // 2026-11-19 20:30 UTC = 2026-11-20 01:30 in Tashkent
    expect(tashkentToday(new Date("2026-11-19T20:30:00Z"))).toBe("2026-11-20");
    expect(tashkentParts("2026-11-19T20:30:00Z")).toEqual({ day: "2026-11-20", time: "01:30" });
    expect(dayBucket("2026-11-20", "2026-11-20")).toBe("today");
    expect(dayBucket("2026-11-19", "2026-11-20")).toBe("yesterday");
    expect(dayBucket("2026-11-01", "2026-11-20")).toBe("older");
  });
});

describe("files & navigation helpers", () => {
  it("matches accept strings by extension and mime", () => {
    expect(fileMatchesAccept({ name: "LC.PDF", type: "" }, ".pdf,.docx")).toBe(true);
    expect(fileMatchesAccept({ name: "a.exe", type: "application/x-msdownload" }, ".pdf,.docx")).toBe(false);
    expect(fileMatchesAccept({ name: "scan", type: "image/png" }, "image/*")).toBe(true);
    expect(fileMatchesAccept({ name: "x", type: "" }, undefined)).toBe(true);
  });
  it("formats sizes", () => {
    expect(fileSize(500)).toEqual({ n: "1", unit: "kb" });
    expect(fileSize(2.5 * 1024 * 1024)).toEqual({ n: "2.5", unit: "mb" });
  });
  it("blocks open redirects in ?next=", () => {
    expect(safeNext("/deals/new?mode=check")).toBe("/deals/new?mode=check");
    expect(safeNext("//evil.com")).toBe("/deals");
    expect(safeNext("https://evil.com")).toBe("/deals");
    expect(safeNext("/\\evil.com")).toBe("/deals");
    expect(safeNext(null)).toBe("/deals");
  });
  it("builds initials and notification links", () => {
    expect(initials("Dilnoza Karimova")).toBe("DK");
    expect(initials("")).toBe("A");
    expect(notificationHref({ url: "/deals/1#overview", dealId: "1" })).toBe("/deals/1#overview");
    expect(notificationHref({ url: "https://evil.com", dealId: "7" })).toBe("/deals/7");
    expect(notificationHref({ url: null, dealId: null })).toBe("/notifications");
  });
  it("decodes VAPID keys", () => {
    expect(Array.from(urlBase64ToUint8Array("AQID_-8"))).toEqual([1, 2, 3, 255, 239]);
  });});

describe("deal deadline ordering (/deals)", () => {
  const mk = (id: string, date: string | null, hard = false, createdAt = "2026-11-01T00:00:00Z") => ({
    id,
    createdAt,
    nextDeadline: date ? { date, hard } : null,
  });
  const deals = [
    mk("none-old", null, false, "2026-10-01T00:00:00Z"),
    mk("soft-far", "2026-12-30"),
    mk("hard-far", "2027-01-15", true),
    mk("overdue", "2026-12-10"),
    mk("none-new", null, false, "2026-12-01T00:00:00Z"),
    mk("soft-near", "2026-12-21"),
    mk("hard-near", "2026-12-21", true),
  ];
  it("sorts cards: overdue / closest first, same day hard first, no deadline last (newest first)", () => {
    expect(sortDealsByDeadline(deals).map((d) => d.id)).toEqual(["overdue", "hard-near", "soft-near", "soft-far", "hard-far", "none-new", "none-old"]);
    expect(deals[0].id).toBe("none-old"); // input untouched
  });
  it("strip: overdue, then hard, then soft — at most 5", () => {
    expect(upcomingDeadlines(deals, "2026-12-19").map((d) => d.id)).toEqual(["overdue", "hard-near", "hard-far", "soft-near", "soft-far"]);
    expect(upcomingDeadlines(deals, "2026-12-19", 2)).toHaveLength(2);
    expect(upcomingDeadlines([mk("x", null)], "2026-12-19")).toEqual([]);
  });
});

describe("i18n dictionaries (common + shell)", () => {
  for (const [name, area] of Object.entries({ common, shell })) {
    it(`${name}: ru, uz, en have the same keys and no empty values`, () => {
      const ru = Object.keys(area.ru).sort();
      expect(Object.keys(area.uz).sort()).toEqual(ru);
      expect(Object.keys(area.en).sort()).toEqual(ru);
      for (const l of ["ru", "uz", "en"] as const) for (const [k, v] of Object.entries(area[l])) expect(v.trim(), `${l}:${k}`).not.toBe("");
    });
  }

  it("covers every enum the other areas render", () => {
    const enums: Record<string, string[]> = {
      status: ["ok", "discrepancy", "needs_review", "not_applicable"],
      doctype: ["LC", "LC_AMENDMENT", ...SHIPPING_DOC_TYPES],
      "doctype.short": ["LC", "LC_AMENDMENT", ...SHIPPING_DOC_TYPES],
      role: ["warehouse", "accountant", "logistics", "manager", "bank", "specialist", "issuer"],
      bankRole: ["advising", "confirming", "nominated", "negotiating", "paying", "issuing", "unknown"],
      severity: ["critical", "major", "minor", "info"],
      "notif.severity": ["critical", "warning", "info"],
      "task.status": ["todo", "in_progress", "done", "blocked"],
      transport: ["road", "sea", "air", "rail", "multimodal"],
      mode: ["roadmap", "check"],
      processing: ["uploaded", "processing", "ready", "error"],
      "fact.status": ["extracted", "confirmed", "unreadable", "missing"],
      verdict: ["ready", "fix_needed", "blocked"],
      milestone: ["lc_review", "amendment", "production", "certificate", "transport_booking", "document_prep", "shipment", "transport_doc", "precheck", "presentation", "expiry", "payment", "repatriation", "custom"],
      "new.status": ["waiting", "uploading", "done", "error"],
      choice: ["roadmap.title", "roadmap.text", "roadmap.go", "check.title", "check.text", "check.go"],
      "common.size": ["kb", "mb"],
      lang: ["ru", "uz", "en"],
      "lang.short": ["ru", "uz", "en"],
    };
    for (const [prefix, values] of Object.entries(enums))
      for (const v of values)
        for (const l of ["ru", "uz", "en"] as const) expect(dictionaries[l][`${prefix}.${v}`], `${l}:${prefix}.${v}`).toBeTruthy();
  });

  it("every literal t(\"key\") in shell-owned files exists in all three languages", () => {
    const root = path.resolve(__dirname, "../..");
    const files = [
      "app/page.tsx", "app/(auth)/AuthFrame.tsx", "app/(auth)/login/LoginForm.tsx", "app/(auth)/register/RegisterForm.tsx",
      "app/deals/DealsList.tsx", "app/deals/new/NewDealForm.tsx", "app/notifications/page.tsx", "app/settings/page.tsx",
      ...fs.readdirSync(path.join(root, "components/ui")).filter((f) => f.endsWith(".tsx")).map((f) => `components/ui/${f}`),
      ...fs.readdirSync(path.join(root, "components/shell")).filter((f) => /\.tsx?$/.test(f)).map((f) => `components/shell/${f}`),
    ];
    const keys = new Set<string>();
    for (const f of files) {
      const src = fs.readFileSync(path.join(root, f), "utf8");
      for (const m of src.matchAll(/\bt\(\s*"([a-zA-Z][\w.]*\.[\w.]+)"/g)) keys.add(m[1]);
      for (const m of src.matchAll(/\?\s*"((?:new|nav|landing|settings|notifs|deals)\.[\w.]+)"\s*:\s*"((?:new|nav|landing|settings|notifs|deals)\.[\w.]+)"/g)) {
        keys.add(m[1]);
        keys.add(m[2]);
      }
      for (const m of src.matchAll(/key:\s*"(nav\.[\w.]+)"/g)) keys.add(m[1]);
    }
    expect(keys.size).toBeGreaterThan(100);
    const missing = [...keys].filter((k) => (["ru", "uz", "en"] as const).some((l) => !dictionaries[l][k]));
    expect(missing).toEqual([]);
  });

  it("interpolates plural-free counters", () => {
    expect(translate("ru", "common.inDays", { n: 10 })).toBe("через 10 дн.");
    expect(translate("ru", "common.overdue", { n: 2 })).toBe("просрочено 2 дн.");
    expect(translate("uz", "common.daysLeft", { n: 3 })).toBe("3 kun qoldi");
    expect(translate("en", "status.needs_review")).toBe("Needs review");
  });
});

describe("UI kit renders (SSR smoke)", () => {
  it("renders atoms with localized text", async () => {
    const React = await import("react");
    // loose createElement: this smoke test only checks the rendered markup
    const h = React.createElement as unknown as (type: unknown, props?: unknown, ...children: unknown[]) => React.ReactElement;
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { I18nProvider } = await import("@/lib/i18n");
    const ui = await import("./index");
    const html = renderToStaticMarkup(
      h(I18nProvider, { initialLang: "ru" },
        h(ui.StatusPill, { status: "discrepancy" }),
        h(ui.StatusPill, { status: "needs_review", solid: true }),
        h(ui.Countdown, { date: "2026-11-20", today: "2026-11-10" }),
        h(ui.Countdown, { date: "2026-11-20", today: "2026-11-22" }),
        h(ui.Badge, { tone: "lime" }, "Лучший"),
        h(ui.SeverityDot, { severity: "warning" }),
        h(ui.Logo, { size: "xl" }),
        h(ui.Sticker, { name: "truck" }),
        h(ui.DocTypeIcon, { docType: "PACKING_LIST", boxed: true, label: "PL" }),
        h(ui.Field, { label: "Сумма", hint: "USD" }, h(ui.Input, { suffix: "USD", value: "1", readOnly: true })),
        h(ui.Tabs, { label: "Разделы", items: [{ id: "a", label: "Обзор" }, { id: "b", label: "Документы", count: 5 }], value: "b" }),
        h(ui.EmptyState, { title: "Пусто", sticker: "bell" }),
        h(ui.ProgressBar, { value: 2, max: 5, label: "Задачи" }),
        h(ui.Chip, { selected: true }, "7 дн."),
      ),
    );
    expect(html).toContain("Расхождение");
    expect(html).toContain("pill-solid-warn");
    expect(html).toContain("через 10 дн.");
    expect(html).toContain("просрочено 2 дн.");
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('aria-selected="true"');
    expect(html).toMatch(/<label[^>]*for="(f[^"]+)"[\s\S]*id="\1"/);
    expect(html).toContain('class="q"');
  });
});

describe("fmtDate (DD-4)", () => {
  it("formats real dates and datetimes, shows «—» for an impossible stored date", () => {
    expect(fmtDate("2026-11-20")).toBe("20.11.2026");
    expect(fmtDate("2026-11-20T10:00:00Z")).toBe("20.11.2026");
    expect(fmtDate("2026-02-31")).toBe("—");
    expect(fmtDate("9999-99-99")).toBe("—");
    expect(fmtDate(null)).toBe("—");
  });
});

describe("deadline notice parsing", () => {
  it("reads task, date, deal and the prepare list from a ru reminder", () => {
    const n = { kind: "deadline", title: "Осталось 10 дней · LC-2026-001", body: "Осталось 10 дней до «Получить накладную CMR» (29.12.2026). Подготовьте: Накладная CMR." };
    expect(parseDeadlineNotice(n)).toEqual({ task: "Получить накладную CMR", date: "2026-12-29", ref: "LC-2026-001", prep: "Накладная CMR", count: null });
  });
  it("reads the count of a per-deal overdue summary (no task id)", () => {
    const n = {
      kind: "overdue",
      taskId: null,
      title: "Просрочено: 3 · LC-2026-001",
      body: "Просрочено 3 задач. Самая давняя — «Получить сертификат», срок 01.12.2026 (18 дн. назад). Подготовьте: Сертификат.",
    };
    expect(parseDeadlineNotice(n)).toEqual({ task: "Получить сертификат", date: "2026-12-01", ref: "LC-2026-001", prep: "Сертификат", count: 3 });
    expect(parseDeadlineNotice({ ...n, title: "Overdue: 12 · Deal" })?.count).toBe(12);
    // a one-task overdue reminder has a task id and no count
    expect(parseDeadlineNotice({ ...n, taskId: "t1" })?.count).toBeNull();
  });
  it("handles today / overdue / en and uz wording", () => {
    expect(parseDeadlineNotice({ kind: "deadline", title: "Сегодня срок · LC-1", body: "Сегодня последний день: «Отгрузка» (19.12.2026)." })).toMatchObject({ task: "Отгрузка", date: "2026-12-19", prep: null });
    expect(parseDeadlineNotice({ kind: "overdue", title: "Overdue · LC-1", body: "“Ship goods” was due on 01.12.2026 (3 days ago). Prepare: Invoice, CMR." })).toMatchObject({ task: "Ship goods", date: "2026-12-01", prep: "Invoice, CMR" });
    expect(parseDeadlineNotice({ kind: "deadline", title: "3 kun qoldi · LC-1", body: "«Yuklash» gacha 3 kun qoldi (22.12.2026). Tayyorlang: CMR." })).toMatchObject({ task: "Yuklash", prep: "CMR" });
  });
  it("returns null for other kinds or shapes", () => {
    expect(parseDeadlineNotice({ kind: "document_ready", title: "Документ обработан", body: "PL-01 v2" })).toBeNull();
    expect(parseDeadlineNotice({ kind: "deadline", title: "x", body: "no quotes 01.01.2026" })).toBeNull();
  });
  it("keeps LC references in one piece", () => {
    expect(noBreakRefs("Сделка LC-2026-001 · Berlin")).toBe("Сделка LC\u20112026\u2011001 · Berlin");
    expect(noBreakRefs("без-номера")).toBe("без-номера");
  });
});

describe("upload helpers", () => {
  it("lists formats from an accept string, folding aliases and skipping mime rules", async () => {
    const { acceptLabel } = await import("./utils");
    expect(acceptLabel(".pdf,.docx,.txt,.jpg,.jpeg,.png")).toBe("PDF, DOCX, TXT, JPG, PNG");
    expect(acceptLabel(".pdf,.html,.htm,application/pdf,image/*")).toBe("PDF, HTML");
    expect(acceptLabel(undefined)).toBe("");
  });
  it("never reports 100% before the last byte", async () => {
    const { uploadPercent } = await import("./utils");
    expect(uploadPercent(0, 0)).toBe(0);
    expect(uploadPercent(50, 100)).toBe(50);
    expect(uploadPercent(999, 1000)).toBe(99);
    expect(uploadPercent(1000, 1000)).toBe(100);
  });
  it("has every upload / reject string in ru, uz and en", () => {
    for (const k of ["common.reject.big", "common.reject.type", "common.upload.sending", "common.upload.processing", "common.upload.offline"]) {
      for (const lang of ["ru", "uz", "en"] as const) expect(common[lang][k], `${lang} ${k}`).toBeTruthy();
    }
    expect(translate("ru", "common.dropFormats", { f: "PDF", n: 20 })).toBe("PDF · до\u00a020\u00a0МБ");
  });
});

describe("page skeleton shape", () => {
  it("matches the page that is about to appear", async () => {
    const { skeletonFor } = await import("@/components/shell/RequireAuth");
    expect(skeletonFor("/deals")).toBe("list");
    expect(skeletonFor("/deals/new")).toBe("form");
    expect(skeletonFor("/deals/deal_1/builder")).toBe("tool");
    expect(skeletonFor("/deals/deal_1")).toBe("deal");
    expect(skeletonFor("/settings")).toBe("narrow");
  });
});

describe("Tabs markup", () => {
  it("splits groups with a hairline and renders a disabled tab as a non-link with its reason", async () => {
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { Tabs } = await import("./Tabs");
    const html = renderToStaticMarkup(
      createElement(Tabs, {
        label: "Разделы",
        value: "overview",
        items: [
          { id: "overview", label: "Обзор" },
          { id: "check", label: "Сверка", disabled: true, disabledHint: "Сначала загрузите аккредитив", href: "/x?tab=check" },
          { id: "chat", label: "ИИ-чат", group: "tools", disabled: true },
        ],
      }),
    );
    expect(html.match(/class="tab-sep"/g)?.length).toBe(1);
    expect(html).toContain('aria-disabled="true"');
    expect(html).not.toContain('href="/x?tab=check"');
    expect(html).toContain("Сначала загрузите аккредитив");
    expect(html).toContain('aria-selected="true"');
  });
});

describe("uz spelling (common + shell)", () => {
  it("writes oʻ / gʻ with U+02BB, never an ASCII apostrophe between letters", () => {
    const bad: string[] = [];
    for (const [name, area] of Object.entries({ common, shell }))
      for (const [k, v] of Object.entries(area.uz)) if (/\p{L}['`‘]\p{L}/u.test(v)) bad.push(`${name}:${k} = ${v}`);
    expect(bad).toEqual([]);
  });
  it("calls AI «SI» in Uzbek, as the deal tabs do", () => {
    const bad = Object.entries({ ...common.uz, ...shell.uz }).filter(([, v]) => /\bAI\b/.test(v)).map(([k]) => k);
    expect(bad).toEqual([]);
  });
});

describe("groupNoticesByDeal", () => {
  const mk = (id: string, dealId: string | null, taskId: string | null, kind: string, body: string, createdAt: string, read = false) => ({
    id, dealId, taskId, kind, title: "t", body, read, createdAt,
  });
  it("one group per deal, folds reminders of one task, counts overdue / today / unread", async () => {
    const { groupNoticesByDeal } = await import("@/components/shell/format");
    const items = [
      mk("1", "a", "t1", "deadline", "Задача «CMR» — срок 25.12.2026.", "2026-12-10T05:00:00Z", true),
      mk("2", "a", "t1", "overdue", "Задача «CMR» — срок 18.12.2026.", "2026-12-19T05:00:00Z"),
      mk("3", "a", "t2", "deadline", "Задача «Банк» — срок 19.12.2026.", "2026-12-19T04:00:00Z", true),
      mk("4", "a", null, "document_ready", "INV-045", "2026-12-19T06:00:00Z"),
      mk("5", "b", "t9", "deadline", "Задача «Отгрузка» — срок 30.12.2026.", "2026-12-18T05:00:00Z", true),
      mk("6", null, null, "system", "hello", "2026-12-19T07:00:00Z"),
    ];
    const g = groupNoticesByDeal(items, "2026-12-19");
    expect(g.map((x) => x.dealId)).toEqual(["a", "b", null]);
    const a = g[0];
    expect(a.entries.map((e) => e.n.id)).toEqual(["2", "3", "4"]);
    expect(a.entries[0].ids.sort()).toEqual(["1", "2"]);
    expect(a.entries[0].due).toBe("2026-12-18");
    expect([a.overdue, a.today, a.unread]).toEqual([1, 1, 2]);
    expect(g[1].unread).toBe(0);
  });
});
