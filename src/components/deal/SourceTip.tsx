"use client";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useT } from "@/lib/i18n";
import type { SourceRef } from "@/lib/types";
import { Icon } from "@/components/ui/Icon";

/**
 * Small «источник» button; click/Enter opens a popover with the verbatim LC quote and page.
 * Closes on Escape, outside click and blur.
 * `quiet`: the pill shows on hover / focus of its row (the row carries `group/row`); touch screens get a small
 * muted file icon instead — the page numbers do not make a third column of noise.
 */
export function SourceTip({ source, quiet }: { source: SourceRef | undefined; quiet?: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const pop = useRef<HTMLSpanElement>(null);
  const id = useId();

  // keep the popover inside the screen: on a phone the button can sit near the right edge
  useLayoutEffect(() => {
    if (!open || !pop.current || !ref.current) return;
    const left = ref.current.getBoundingClientRect().left;
    const over = left + pop.current.offsetWidth - (window.innerWidth - 12);
    const shift = over > 0 ? -Math.min(over, Math.max(0, left - 12)) : 0;
    pop.current.style.transform = shift ? `translateX(${shift}px)` : "";
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node))
        setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!source || (!source.quote && source.page == null)) return null;
  return (
    <span ref={ref} className="relative inline-block">
      {/* 40 px tall hit area; the visible pill is the inner span (the row height does not grow) */}
      <button
        type="button"
        className="group -my-2 inline-flex min-h-10 items-center align-middle"
        aria-expanded={open}
        aria-controls={id}
        aria-label={`${t("deal.terms.source")}${source.page != null ? `, ${t("deal.terms.page", { n: source.page })}` : ""}`}
        title={t("deal.terms.source")}
        onClick={() => setOpen((o) => !o)}
      >
        <span
          className={
            "inline-flex h-6 items-center gap-1 rounded-pill border px-2 text-[0.75rem] font-semibold tabular-nums transition-[color,border-color,opacity] " +
            (open
              ? "border-ink bg-ink text-white"
              : "border-line bg-bg-2 text-ink-3 group-hover:border-ink group-hover:text-ink") +
            (quiet && !open
              ? " opacity-0 group-focus-visible:opacity-100 group-hover/row:opacity-100 group-focus-within/row:opacity-100 [@media(hover:none)]:border-transparent [@media(hover:none)]:bg-transparent [@media(hover:none)]:px-1 [@media(hover:none)]:opacity-60"
              : "")
          }
          aria-hidden="true"
        >
          <Icon name="file" size={12} />
          <span className={quiet && !open ? "[@media(hover:none)]:hidden" : undefined}>
            {source.page != null
              ? t("deal.terms.page", { n: source.page })
              : t("deal.terms.source")}
          </span>
        </span>
      </button>
      {open && (
        <span
          ref={pop}
          id={id}
          role="tooltip"
          className="absolute left-0 top-[calc(100%-2px)] z-30 block w-[min(20rem,78vw)] rounded-field border border-line bg-paper p-3 text-left text-sm font-normal text-ink shadow-pop"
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
        </span>
      )}
    </span>
  );
}
