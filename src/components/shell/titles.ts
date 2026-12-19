/**
 * Browser-tab titles, translated. Shared by the server (generateMetadata, see ./meta.ts) and the client
 * (re-titling the open tab when the language is switched without a reload, see AppShell).
 * Keys live in dict/shell.ts under meta.*; a page title is «<page> · Aniq», the landing uses meta.default as is.
 */
import type { Lang } from "@/lib/types";
import { dictionaries } from "@/lib/i18n/dict";

export const TITLE_SUFFIX = " · Aniq";
const LANGS: Lang[] = ["ru", "uz", "en"];

export function langFrom(value: string | null | undefined): Lang {
  return value === "uz" || value === "en" ? value : "ru";
}

/** The page part of a title («Вход»), without the « · Aniq» suffix. */
export function titleText(lang: Lang, key: string): string {
  return dictionaries[lang]?.[key] ?? dictionaries.ru[key] ?? key;
}

/** Full tab title as Next renders it: the default stands alone, a page title gets the template suffix. */
export function fullTitle(lang: Lang, key: string): string {
  const s = titleText(lang, key);
  return key === "meta.default" ? s : s + TITLE_SUFFIX;
}

/**
 * Translates the tab title the server rendered into another language: finds which meta.* key (in any language)
 * produced `current` and returns the same key in `lang`. Unknown titles (set by a page itself) → null, left alone.
 * @example retitle("Вход · Aniq", "en") // "Sign in · Aniq"
 */
export function retitle(current: string, lang: Lang): string | null {
  const page = current.endsWith(TITLE_SUFFIX) ? current.slice(0, -TITLE_SUFFIX.length) : null;
  for (const l of LANGS) {
    for (const [key, value] of Object.entries(dictionaries[l])) {
      if (!key.startsWith("meta.") || key === "meta.description") continue;
      if (key === "meta.default" ? value === current : page !== null && value === page) return fullTitle(lang, key);
    }
  }
  return null;
}
