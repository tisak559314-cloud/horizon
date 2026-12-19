"use client";
/**
 * Minimal i18n for Aniq (ru / uz / en).
 * Each UI area owns its own dictionary file in ./dict/ to avoid edit conflicts:
 *   dict/common.ts  — shared words (statuses, doc types, buttons)   [owner: UI shell]
 *   dict/shell.ts   — layout, nav, auth, landing, deals list, notifications, settings [owner: UI shell]
 *   dict/deal.ts    — deal workspace: overview/roadmap, documents, check report      [owner: UI deal]
 *   dict/tools.ts   — builder, chat, calculator, rules catalog                         [owner: UI tools]
 * Keys are flat dot-paths, e.g. t("deal.tabs.documents"). Missing keys fall back to ru, then to the key itself.
 * Interpolation: t("x.daysLeft", { n: 10 }) replaces "{n}".
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { isValidIso } from "@/lib/engine/dates";
import type { Lang } from "@/lib/types";
import { dictionaries } from "./dict";

type Vars = Record<string, string | number>;

export function translate(lang: Lang, key: string, vars?: Vars): string {
  const raw = dictionaries[lang]?.[key] ?? dictionaries.ru[key] ?? key;
  if (!vars) return raw;
  return raw.replace(/\{(\w+)\}/g, (_, k: string) => (vars[k] !== undefined ? String(vars[k]) : `{${k}}`));
}

interface I18nCtx {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (key: string, vars?: Vars) => string;
}

const Ctx = createContext<I18nCtx | null>(null);
const STORAGE_KEY = "aniq_lang";

export function I18nProvider({ children, initialLang = "ru" }: { children: ReactNode; initialLang?: Lang }) {
  const [lang, setLangState] = useState<Lang>(initialLang);

  useEffect(() => {
    const saved = typeof window !== "undefined" ? (window.localStorage.getItem(STORAGE_KEY) as Lang | null) : null;
    // One-time sync from an external store (localStorage) after hydration; the cookie already covers SSR.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if ((saved === "ru" || saved === "uz" || saved === "en") && saved !== initialLang) setLangState(saved);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (typeof document !== "undefined") document.documentElement.lang = lang;
  }, [lang]);

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    try {
      window.localStorage.setItem(STORAGE_KEY, l);
      document.cookie = `${STORAGE_KEY}=${l}; path=/; max-age=31536000; samesite=lax`;
    } catch {
      /* ignore */
    }
  }, []);

  const t = useCallback((key: string, vars?: Vars) => translate(lang, key, vars), [lang]);
  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n(): I18nCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error("useI18n must be used inside <I18nProvider>");
  return v;
}

export function useT() {
  return useI18n().t;
}

/** Locale-aware formatting helpers (numbers with thin spaces like "100 000", dates "20.11.2026"). */
export function fmtNumber(n: number | null | undefined, lang: Lang = "ru", digits = 0): string {
  if (n === null || n === undefined || Number.isNaN(n)) return "—";
  const locale = lang === "en" ? "en-US" : lang === "uz" ? "uz-Latn-UZ" : "ru-RU";
  return new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n);
}

export function fmtMoney(n: number | null | undefined, currency = "USD", lang: Lang = "ru"): string {
  if (n === null || n === undefined || Number.isNaN(n)) return "—";
  const digits = Number.isInteger(n) ? 0 : 2;
  return `${fmtNumber(n, lang, digits)} ${currency}`;
}

/** "2026-11-20" → "20.11.2026" (no timezone shifts: pure string math). */
export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  // an impossible stored date («2026-02-31», «9999-99-99») is shown as «—», never reformatted into something plausible
  if (!isValidIso(m[0])) return "—";
  return `${m[3]}.${m[2]}.${m[1]}`;
}
