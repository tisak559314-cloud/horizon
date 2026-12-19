"use client";
import Link from "next/link";
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { cx } from "./utils";

export interface TabItem {
  id: string;
  label: string;
  /** Small counter bubble. */
  count?: number | string;
  /** Render the tab as a link (route-based tabs). */
  href?: string;
  /**
   * Tabs with the same group sit together; a hairline divides consecutive groups
   * (e.g. deal sections | tools: `group: "tools"` on Конструктор, Расходы, ИИ-чат).
   */
  group?: string;
  /** Greyed out, not clickable, skipped by the keyboard (e.g. «Сверка» before the LC is uploaded). */
  disabled?: boolean;
  /** Why the tab is disabled — shown as a tooltip and read by screen readers. */
  disabledHint?: string;
}

export interface TabsProps {
  items: TabItem[];
  /** Controlled active id. When omitted with `hash`, the active id follows location.hash. */
  value?: string;
  onChange?: (id: string) => void;
  /** Sync the active tab with the URL hash (#documents). */
  hash?: boolean;
  /** Accessible name of the tab list. */
  label: string;
  /** Prefix for panel ids: tab "docs" controls element id `${idPrefix}-docs`. Default "tab". */
  idPrefix?: string;
  className?: string;
}

// useLayoutEffect warns on the server; the scroll fix-up only matters in the browser
const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * Segmented tabs: one white track, the active tab black. Groups are split by a hairline.
 * Fits in one row from 1024px; on narrow screens the track scrolls sideways with a fade on the cut edge
 * and keeps the active tab in view. Keyboard: ←/→/Home/End (disabled tabs are skipped).
 * Render panels yourself with id `${idPrefix}-${id}` and role="tabpanel".
 * @example <Tabs label="Разделы" items={[{id:"overview",label:"Обзор"},{id:"chat",label:"ИИ-чат",group:"tools"}]} hash />
 */
export function Tabs({ items, value, onChange, hash, label, idPrefix = "tab", className }: TabsProps) {
  const [hashValue, setHashValue] = useState<string | null>(null);
  const refs = useRef<Array<HTMLElement | null>>([]);
  const scroller = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ start: false, end: false });

  useEffect(() => {
    if (!hash) return;
    const read = () => {
      const h = window.location.hash.replace(/^#/, "");
      setHashValue(items.some((i) => i.id === h && !i.disabled) ? h : null);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, [hash, items]);

  const active = value ?? hashValue ?? items.find((i) => !i.disabled)?.id ?? items[0]?.id;

  /** Which edges are cut off (drives the fade masks). */
  const measure = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    const next = { start: el.scrollLeft > 2, end: el.scrollLeft < max - 2 };
    setEdges((e) => (e.start === next.start && e.end === next.end ? e : next));
  }, []);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [measure]);

  // the active tab is always fully visible (phones: the row scrolls sideways)
  useIsoLayoutEffect(() => {
    const el = scroller.current;
    const idx = items.findIndex((i) => i.id === active);
    const tab = refs.current[idx];
    if (!el || !tab || el.scrollWidth <= el.clientWidth) return;
    const r = tab.getBoundingClientRect();
    const b = el.getBoundingClientRect();
    const pad = 28; // clear of the fade
    if (r.left < b.left + pad || r.right > b.right - pad) {
      el.scrollLeft += r.left - b.left - Math.max(pad, (b.width - r.width) / 2);
    }
    measure();
  }, [active, items.length, measure]);

  const select = (id: string) => {
    if (hash && value === undefined) {
      history.replaceState(null, "", `#${id}`);
      setHashValue(id);
    } else if (hash) {
      history.replaceState(null, "", `#${id}`);
    }
    onChange?.(id);
  };

  const onKey = (e: KeyboardEvent, idx: number) => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    let next = -1;
    if (step) {
      for (let k = 1; k <= items.length; k++) {
        const j = (idx + step * k + items.length * k) % items.length;
        if (!items[j].disabled) { next = j; break; }
      }
    } else if (e.key === "Home") next = items.findIndex((i) => !i.disabled);
    else if (e.key === "End") next = items.length - 1 - [...items].reverse().findIndex((i) => !i.disabled);
    if (next < 0 || next === idx) return;
    e.preventDefault();
    refs.current[next]?.focus();
    if (!items[next].href) select(items[next].id);
  };

  return (
    <div className={cx("tabs-wrap", edges.start && "fade-start", edges.end && "fade-end", className)}>
      <div ref={scroller} role="tablist" aria-label={label} className="tabs" onScroll={measure}>
        {items.map((it, i) => {
          const selected = it.id === active;
          const divider = i > 0 && (items[i - 1].group ?? "") !== (it.group ?? "");
          const common = {
            role: "tab" as const,
            id: `${idPrefix}-tab-${it.id}`,
            "aria-selected": selected,
            "aria-controls": `${idPrefix}-${it.id}`,
            tabIndex: selected && !it.disabled ? 0 : -1,
            className: "tab",
            onKeyDown: (e: KeyboardEvent) => onKey(e, i),
          };
          const content = (
            <>
              {it.label}
              {it.count !== undefined && <span className="tab-count tabular-nums">{it.count}</span>}
              {it.disabled && it.disabledHint ? <span className="sr-only">. {it.disabledHint}</span> : null}
            </>
          );
          const setRef = (el: HTMLElement | null) => {
            refs.current[i] = el;
          };
          const node = it.disabled ? (
            // a disabled link is not a link: a span that keeps the tab role and says why
            <span key={it.id} ref={setRef} {...common} aria-disabled="true" title={it.disabledHint}>
              {content}
            </span>
          ) : it.href ? (
            <Link key={it.id} href={it.href} ref={setRef} {...common} onClick={() => onChange?.(it.id)}>
              {content}
            </Link>
          ) : (
            <button key={it.id} type="button" ref={setRef} {...common} onClick={() => select(it.id)}>
              {content}
            </button>
          );
          return divider ? (
            <Fragment key={it.id}>
              <span className="tab-sep" aria-hidden="true" />
              {node}
            </Fragment>
          ) : (
            node
          );
        })}
      </div>
    </div>
  );
}
