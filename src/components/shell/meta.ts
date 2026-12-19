/**
 * Server-only helpers for translated <title>s: the UI language comes from the aniq_lang cookie
 * (mirrored by I18nProvider), the same way RootLayout picks <html lang>.
 * @example export const generateMetadata = () => pageMetadata("meta.rules");
 */
import type { Metadata } from "next";
import { cookies } from "next/headers";
import type { Lang } from "@/lib/types";
import { langFrom, titleText, TITLE_SUFFIX } from "./titles";

export async function requestLang(): Promise<Lang> {
  return langFrom((await cookies()).get("aniq_lang")?.value);
}

/** Root layout: translated default title, the « · Aniq» template and description. */
export async function rootMetadata(): Promise<Pick<Metadata, "title" | "description">> {
  const lang = await requestLang();
  return {
    title: { default: titleText(lang, "meta.default"), template: `%s${TITLE_SUFFIX}` },
    description: titleText(lang, "meta.description"),
  };
}

/** A page's own title (rendered through the root template as «<title> · Aniq»). */
export async function pageMetadata(key: string): Promise<Metadata> {
  return { title: titleText(await requestLang(), key) };
}
