import { describe, expect, it } from "vitest";
import { dictionaries } from "@/lib/i18n/dict";
import { withNext } from "@/components/ui/utils";
import { dealFilterFromQuery, overdueOf, sortDealsByDeadline } from "./format";
import { fullTitle, langFrom, retitle, titleText } from "./titles";

describe("tab titles (AUTH-4 / P13)", () => {
  it("reads the language cookie value, defaulting to ru", () => {
    expect(langFrom("uz")).toBe("uz");
    expect(langFrom("en")).toBe("en");
    expect(langFrom("de")).toBe("ru");
    expect(langFrom(undefined)).toBe("ru");
  });

  it("translates page titles and keeps the template suffix", () => {
    expect(fullTitle("ru", "meta.login")).toBe("Вход · Aniq");
    expect(fullTitle("en", "meta.login")).toBe("Sign in · Aniq");
    expect(fullTitle("uz", "meta.notFound")).toBe("Sahifa topilmadi · Aniq");
    // the landing title stands alone (no « · Aniq» after «Aniq — …»)
    expect(fullTitle("en", "meta.default")).toBe(titleText("en", "meta.default"));
    expect(fullTitle("en", "meta.default").endsWith(" · Aniq")).toBe(false);
  });

  it("retitles the server-rendered title into the newly chosen language", () => {
    expect(retitle("Каталог проверок 01–18 · Aniq", "en")).toBe("Checks catalog 01–18 · Aniq");
    expect(retitle("Checks catalog 01–18 · Aniq", "uz")).toBe("Tekshiruvlar katalogi 01–18 · Aniq");
    expect(retitle(titleText("ru", "meta.default"), "uz")).toBe(titleText("uz", "meta.default"));
    expect(retitle("Вход · Aniq", "ru")).toBe("Вход · Aniq");
    // a title a page set by itself is left alone
    expect(retitle("Something else · Aniq", "en")).toBeNull();
    expect(retitle("Вход", "en")).toBeNull();
  });

  it("has every page title in all three languages, distinct per language", () => {
    const keys = Object.keys(dictionaries.ru).filter((k) => k.startsWith("meta."));
    expect(keys.length).toBeGreaterThanOrEqual(15);
    for (const l of ["ru", "uz", "en"] as const) {
      for (const k of keys) expect(dictionaries[l][k], `${l}:${k}`).toBeTruthy();
      // retitle() looks titles up by value: two keys with one text would be ambiguous
      const values = keys.filter((k) => k !== "meta.description").map((k) => dictionaries[l][k]);
      expect(new Set(values).size, l).toBe(values.length);
    }
  });

  it("uses an action, not a status, for UZ «mark all read» (AUTH-6 / DD-8)", () => {
    expect(dictionaries.uz["notifs.readAll"]).toBe("Hammasini oʻqish");
    expect(dictionaries.uz["bell.readAll"]).toBe(dictionaries.uz["notifs.readAll"]);
  });
});

describe("login / register cross links keep ?next (P4)", () => {
  it("carries a safe in-app target and drops unsafe or missing ones", () => {
    expect(withNext("/register", "/deals/new?mode=check")).toBe("/register?next=%2Fdeals%2Fnew%3Fmode%3Dcheck");
    expect(withNext("/login", "/rules")).toBe("/login?next=%2Frules");
    expect(withNext("/login", null)).toBe("/login");
    expect(withNext("/login", "")).toBe("/login");
    expect(withNext("/login", "//evil.com")).toBe("/login");
    expect(withNext("/login", "https://evil.com")).toBe("/login");
  });
});

describe("deal list (DD-6, RM-5)", () => {
  it("reads the filter from ?mode=", () => {
    expect(dealFilterFromQuery("check")).toBe("check");
    expect(dealFilterFromQuery("roadmap")).toBe("roadmap");
    expect(dealFilterFromQuery("x")).toBe("all");
    expect(dealFilterFromQuery(null)).toBe("all");
  });

  const deal = (id: string, next: string | null, overdue: string | null = null, overdueCount = overdue ? 1 : 0) => ({
    id,
    createdAt: "2026-12-01T00:00:00Z",
    nextDeadline: next ? { title: `next-${id}`, date: next, daysLeft: 0, hard: false } : null,
    oldestOverdue: overdue ? { title: `late-${id}`, date: overdue, daysLeft: -1, hard: false } : null,
    overdueCount,
  });

  it("shows the oldest overdue task instead of hiding it behind the next upcoming one", () => {
    expect(overdueOf(deal("a", "2026-12-21", "2026-12-14", 2), "2026-12-19")).toEqual({ title: "late-a", date: "2026-12-14", count: 2 });
    expect(overdueOf(deal("b", "2026-12-21"), "2026-12-19")).toBeNull();
    // a server that reports only the next deadline: a past one is still overdue
    expect(overdueOf(deal("c", "2026-12-17"), "2026-12-19")).toEqual({ title: "next-c", date: "2026-12-17", count: 1 });
    expect(overdueOf({ nextDeadline: null }, "2026-12-19")).toBeNull();
  });

  it("puts deals with overdue work first", () => {
    const list = [deal("soon", "2026-12-20"), deal("late", "2026-12-25", "2026-12-14"), deal("none", null)];
    expect(sortDealsByDeadline(list).map((d) => d.id)).toEqual(["late", "soon", "none"]);
  });
});

describe("Field shows the hint or the error, never both (AUTH-5)", () => {
  it("replaces the hint with the error and describes the control by the error alone", async () => {
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { Field, Input } = await import("@/components/ui/Field");
    const withError = renderToStaticMarkup(createElement(Field, { label: "Пароль", id: "pw", hint: "Не короче 8 символов", error: "Заполните поле", children: createElement(Input, {}) }));
    expect(withError).toContain("Заполните поле");
    expect(withError).not.toContain("Не короче 8 символов");
    expect(withError).toContain('aria-describedby="pw-err"');
    expect(withError).toContain('aria-invalid="true"');
    const calm = renderToStaticMarkup(createElement(Field, { label: "Пароль", id: "pw", hint: "Не короче 8 символов", children: createElement(Input, {}) }));
    expect(calm).toContain("Не короче 8 символов");
    expect(calm).toContain('aria-describedby="pw-hint"');
    expect(calm).not.toContain("aria-invalid");
  });
});
