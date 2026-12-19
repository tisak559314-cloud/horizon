/**
 * /rules view model (pure, server-safe — no "use client"): categories, the filters kept in the address and the search.
 * Tested in tools.test.ts.
 */

export type Cat = "docs" | "money" | "goods" | "transport";

/** Categories in the order a document set is usually read: papers and parties → money → goods → transport and dates. */
export const RULE_CATS: Array<{ key: Cat; codes: string[] }> = [
  { key: "docs", codes: ["01", "02", "03", "04", "16", "18"] },
  { key: "money", codes: ["06", "07", "08", "09"] },
  { key: "goods", codes: ["05", "10", "11", "12", "17"] },
  { key: "transport", codes: ["13", "14", "15"] },
];
/** Filters kept in the address (?q=вес&g=money&crit=1&sort=num), so Back and a shared link open the same list. */
export interface RulesView {
  q: string;
  cat: Cat | "all";
  critOnly: boolean;
  byNum: boolean;
}

/** `?q=&g=&crit=1&sort=num` → view; unknown values fall back to the defaults. */
export function parseRulesView(sp: Record<string, string | string[] | undefined> | URLSearchParams | null | undefined): RulesView {
  const get = (k: string): string => {
    if (!sp) return "";
    if (sp instanceof URLSearchParams) return sp.get(k) ?? "";
    const v = sp[k];
    return (Array.isArray(v) ? v[0] : v) ?? "";
  };
  const g = get("g");
  return {
    q: get("q").slice(0, 80),
    cat: RULE_CATS.some((c) => c.key === g) ? (g as Cat) : "all",
    critOnly: get("crit") === "1",
    byNum: get("sort") === "num",
  };
}

/** View → query string; keys at their default are left out, so the plain /rules stays clean. */
export function rulesQuery(v: RulesView): string {
  const p = new URLSearchParams();
  if (v.q.trim()) p.set("q", v.q.trim());
  if (v.cat !== "all") p.set("g", v.cat);
  if (v.critOnly) p.set("crit", "1");
  if (v.byNum) p.set("sort", "num");
  const s = p.toString();
  return s ? `?${s}` : "";
}

const norm = (s: string) => s.toLowerCase().replace(/ё/g, "е").replace(/[  ]/g, " ");

/**
 * Search: every word of the query must be found. A long word also matches by its stem, so «подпись» finds «подписи»
 * and «печать» finds «печати» (word forms differ in the last letters).
 */
export function matchesQuery(haystack: string[], query: string): boolean {
  const words = norm(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const text = norm(haystack.join(" \n "));
  return words.every((w) => text.includes(w) || (w.length >= 5 && text.includes(w.slice(0, Math.max(4, w.length - 2)))));
}

