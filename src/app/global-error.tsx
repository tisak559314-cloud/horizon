"use client";
import "@fontsource-variable/unbounded";
import "@fontsource-variable/onest";
import "./globals.css";
import { translate } from "@/lib/i18n";
import type { Lang } from "@/lib/types";

/**
 * Last-resort boundary: the root layout itself failed, so there is no shell and no i18n provider.
 * Same calm card as error.tsx, in the language saved in the `aniq_lang` cookie.
 */
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  const saved = typeof document !== "undefined" ? /(?:^|;\s*)aniq_lang=(ru|uz|en)/.exec(document.cookie)?.[1] : undefined;
  const lang: Lang = saved === "uz" || saved === "en" ? saved : "ru";
  const t = (k: string) => translate(lang, k);
  return (
    <html lang={lang}>
      <body>
        <title>{`${t("err.title")} · Aniq`}</title>
        <main className="page-narrow grid min-h-[80vh] content-center py-10">
          <div className="card grid justify-items-center gap-3 px-6 py-12 text-center" role="alert">
            <span className="logo-word text-[2.4rem]" aria-label="Aniq">
              ani<span className="q">q</span>
            </span>
            <span className="mt-4 block text-sm font-bold uppercase tracking-[0.08em] text-ink-3">{t("err.code")}</span>
            <h1 className="h3">{t("err.title")}</h1>
            <p className="m-0 max-w-[34em] text-ink-3">{t("err.text")}</p>
            <div className="btn-row mt-2 justify-center">
              <button type="button" className="btn btn-dark" onClick={() => retry()}>
                {t("btn.retry")}
              </button>
              {/* a full page load, not a client transition: the root layout itself is what failed */}
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
              <a className="btn" href="/">
                {t("nf.home")}
              </a>
            </div>
          </div>
        </main>
      </body>
    </html>
  );
}
