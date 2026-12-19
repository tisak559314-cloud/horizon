"use client";
import type { ReactNode } from "react";
import { useT } from "@/lib/i18n";
import { LangSwitch } from "@/components/ui/LangSwitch";
import { Logo } from "@/components/ui/Logo";
import { Sticker } from "@/components/ui/Sticker";
import { ReportPreview } from "@/components/shell/ReportPreview";
import { Button } from "@/components/ui/Button";

/**
 * /login and /register (no app chrome). Wide screens: a blue panel with what the service does on the left,
 * the form on the right — both top-aligned; the panel has the same fixed rhythm (title, steps, report) on both pages.
 * Phones: the form alone, right under the logo. The demo entry is the same white button under «или» on both pages.
 */
export function AuthFrame({ title, lead, children, footer }: { title: string; lead?: string; children: ReactNode; footer: ReactNode }) {
  const t = useT();
  return (
    <div className="relative min-h-dvh">
      <div className="page flex items-center justify-between py-3">
        <Logo href="/" size="s" label={t("nav.toHome")} />
        <LangSwitch />
      </div>
      <div className="page grid gap-6 pb-12 pt-2 md:pt-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,480px)] lg:items-start lg:gap-8">
        <aside className="auth-panel hide-below-lg" aria-hidden="true">
          <p className="relative z-[1] m-0 max-w-[13em] font-display text-[clamp(1.6rem,2.6vw,2.4rem)] font-bold leading-[1.08] tracking-[-0.03em]">
            <span className="block">{t("landing.title.pre")}</span>
            <span className="hl mt-[0.14em]">{t("landing.title.hl")}</span>
          </p>
          <ol className="relative z-[1] m-0 grid list-none gap-3 p-0">
            {(["1", "2", "3"] as const).map((k) => (
              <li key={k} className="flex items-center gap-3 font-semibold">
                <span className="grid size-9 shrink-0 place-items-center rounded-full border-[1.5px] border-ink bg-lime font-display text-sm font-extrabold text-ink tabular-nums">
                  {k}
                </span>
                {t(`landing.how.${k}.title`)}
              </li>
            ))}
          </ol>
          <ReportPreview />
          {/* top-right, clear of the report card; only where the panel is wide enough to hold it beside the title */}
          <Sticker name="stamp" size={96} rotate={8} absolute flip className="auth-stamp" style={{ right: "6%", top: "7%" }} />
        </aside>
        <div className="grid content-start justify-items-center">
          <div className="card w-full max-w-[480px]">
            <h1 className={lead ? "h2 mb-2" : "h2 mb-6"}>{title}</h1>
            {lead ? <p className="mb-6 mt-0 text-ink-2">{lead}</p> : null}
            {children}
          </div>
          <div className="mt-4 text-center text-[0.95rem]">{footer}</div>
        </div>
      </div>
    </div>
  );
}

/**
 * After a submit with mistakes: move focus to the first field marked invalid, so a keyboard user (or a phone,
 * where the field can be off-screen) lands on what to fix. Runs after React has committed the errors (a macrotask
 * after the submit event, which React flushes synchronously).
 */
export function focusFirstInvalid(form: HTMLFormElement | null) {
  setTimeout(() => form?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(), 0);
}

/** «или» + white «Войти в демо» + one line about the demo — identical on /login and /register. */
export function DemoEntry({ loading, disabled, onClick }: { loading: boolean; disabled: boolean; onClick: () => void }) {
  const t = useT();
  return (
    <>
      <div className="flex items-center gap-3 text-sm text-ink-3" aria-hidden="true">
        <span className="divider flex-1" />
        {t("auth.or")}
        <span className="divider flex-1" />
      </div>
      <Button variant="white" size="l" icon="sparkle" block loading={loading} disabled={disabled} onClick={onClick}>
        {t("auth.demo")}
      </Button>
      <p className="m-0 text-center text-sm text-ink-3">{t("auth.demoNote")}</p>
    </>
  );
}
