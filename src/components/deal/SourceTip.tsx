"use client";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useT } from "@/lib/i18n";
import type { SourceRef } from "@/lib/types";
import { Icon } from "@/components/ui/Icon";

/**
 * Small «источник» button; click/Enter opens a popover with the verbatim LC quote and page.
 * Closes on Escape, outside click and blur.
 * The button is a 40×40 tap target whatever the size of the visible pill.
 * `quiet`: a round file icon that shows on hover / focus of its row (the row carries `group/row`), muted but always
 * there on touch screens — the page numbers do not make a third column of noise; the page is in the quote.
 */
export function SourceTip({ source, quiet }: { source: SourceRef | undefined; quiet?: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const pop = useRef<HTMLSpanElement>(null);
  const id = useId();

  /**
   * Where the quote opens: above the button when there is room (so it never covers the value it explains — in the
   * key-figure tiles the number sits right under the button), below otherwise; its right edge at the button,
   * kept inside the screen. It lives in a portal with fixed coordinates, so a card's rounded `overflow-hidden`
   * never clips it; it follows the button on scroll.
   */
  const place = useCallback(() => {
    if (!pop.current || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    const w = pop.current.offsetWidth;
    const h = pop.current.offsetHeight;
    const topbar = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--topbar-h")) || 64;
    const left = Math.max(12, Math.min(r.right - w, window.innerWidth - 12 - w));
    const above = r.top - h - 6 >= topbar + 8;
    pop.current.style.left = `${left}px`;
    pop.current.style.top = `${above ? r.top - h - 4 : r.bottom + 2}px`;
    pop.current.style.visibility = "visible";
  }, []);

  useLayoutEffect(() => {
    if (open) place();
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      const target = e.target as Node;
      if (ref.current?.contains(target) || pop.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [open, place]);

  if (!source || (!source.quote && source.page == null)) return null;
  return (
    <span ref={ref} className="relative inline-block">
      {/* 40 px tall hit area; the visible pill is the inner span (the row height does not grow) */}
      <button
        type="button"
        className="group -my-2 inline-flex min-h-10 min-w-10 items-center justify-center align-middle"
        aria-expanded={open}
        aria-controls={id}
        aria-label={`${t("deal.terms.source")}${source.page != null ? `, ${t("deal.terms.page", { n: source.page })}` : ""}`}
        title={t("deal.terms.source")}
        onClick={() => setOpen((o) => !o)}
      >
        <span
          className={
            "inline-flex h-6 items-center gap-1 rounded-pill border text-[0.75rem] font-semibold tabular-nums transition-[color,border-color,opacity] " +
            (quiet ? "w-6 justify-center " : "px-2 ") +
            (open
              ? "border-ink bg-ink text-white"
              : "border-line bg-bg-2 text-ink-3 group-hover:border-ink group-hover:text-ink") +
            (quiet && !open
              ? " opacity-0 group-focus-visible:opacity-100 group-hover/row:opacity-100 group-focus-within/row:opacity-100 [@media(hover:none)]:border-transparent [@media(hover:none)]:bg-transparent [@media(hover:none)]:opacity-60"
              : "")
          }
          aria-hidden="true"
        >
          <Icon name="file" size={12} />
          {/* quiet: the icon alone, open or not — the row keeps its width; the page is in the quote and the label */}
          {quiet ? null : (
            <span>
              {source.page != null
                ? t("deal.terms.page", { n: source.page })
                : t("deal.terms.source")}
            </span>
          )}
        </span>
      </button>
      {open && typeof document !== "undefined" ? createPortal(
        <span
          ref={pop}
          id={id}
          role="tooltip"
          className="invisible fixed top-0 left-0 z-[60] block w-[min(20rem,78vw)] rounded-field border border-line bg-paper p-3 text-left text-sm font-normal text-ink shadow-pop"
        >
          {source.quote ? (
            <q className="block font-mono text-[0.8rem] leading-snug break-words">
              {source.quote}
            </q>
          ) : null}
          <span className="mt-1.5 block text-xs text-ink-3">
            {source.page != null
              ? t("deal.terms.page", { n: source.page })
              : t("deal.terms.noPage")}
            {source.confidence != null
              ? ` · ${t("deal.terms.confidence", { n: Math.round(source.confidence * 100) })}`
              : ""}
          </span>
        </span>,
        document.body,
      ) : null}
    </span>
  );
}
