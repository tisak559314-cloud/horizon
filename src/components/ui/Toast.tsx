"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useT } from "@/lib/i18n";
import { Icon } from "./Icon";
import { cx } from "./utils";

export type ToastTone = "ok" | "error" | "warn" | "info";
export interface ToastInput {
  title: string;
  body?: string;
  tone?: ToastTone;
  /** ms before auto-dismiss; default 4500 (errors 7000). */
  duration?: number;
}
interface ToastItem extends Required<Pick<ToastInput, "title" | "tone">> {
  id: number;
  body?: string;
}

interface ToastApi {
  /** Show a toast. String shorthand = neutral info toast. */
  toast: (t: ToastInput | string) => void;
  success: (title: string, body?: string) => void;
  error: (title: string, body?: string) => void;
}

const Ctx = createContext<ToastApi | null>(null);

/** Mount once near the root (done in app/layout.tsx). */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const seq = useRef(0);

  const dismiss = useCallback((id: number) => setItems((xs) => xs.filter((x) => x.id !== id)), []);

  const toast = useCallback(
    (input: ToastInput | string) => {
      const v: ToastInput = typeof input === "string" ? { title: input } : input;
      const id = ++seq.current;
      const tone = v.tone ?? "info";
      setItems((xs) => [...xs.slice(-2), { id, title: v.title, body: v.body, tone }]);
      window.setTimeout(() => dismiss(id), v.duration ?? (tone === "error" ? 7000 : 4500));
    },
    [dismiss],
  );

  const api = useMemo<ToastApi>(
    () => ({
      toast,
      success: (title, body) => toast({ title, body, tone: "ok" }),
      error: (title, body) => toast({ title, body, tone: "error" }),
    }),
    [toast],
  );

  return (
    <Ctx.Provider value={api}>
      {children}
      <ToastRegion items={items} onDismiss={dismiss} />
    </Ctx.Provider>
  );
}

function ToastRegion({ items, onDismiss }: { items: ToastItem[]; onDismiss: (id: number) => void }) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  // An open <dialog> lives in the browser's top layer, above any z-index: a toast fired from inside a modal
  // («Ошибка сохранения») would hide behind its backdrop. As a manual popover the region joins the top layer
  // too — re-shown on every new toast, so it lands above the dialog that is open now.
  // shown once and kept open (an empty region is invisible), so new toasts are inserted into a live, visible region
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof el.showPopover !== "function") return;
    try {
      if (!el.matches(":popover-open")) el.showPopover();
    } catch {
      /* popover unsupported: the fixed position still shows it outside dialogs */
    }
  }, []);
  // a dialog opened later sits above us in the top layer: re-enter it so the new toast is on top
  useEffect(() => {
    const el = ref.current;
    if (!el || !items.length || typeof el.showPopover !== "function" || !document.querySelector("dialog[open]")) return;
    try {
      el.hidePopover();
      el.showPopover();
    } catch {
      /* ignore */
    }
  }, [items]);
  return (
    <div ref={ref} popover="manual" className="toasts" role="status" aria-live="polite" aria-atomic="false">
      {items.map((it) => (
        <div key={it.id} className={cx("toast", it.tone === "error" && "toast-error", it.tone === "warn" && "toast-warn", it.tone === "ok" && "toast-ok")}>
          <span className="toast-mark" aria-hidden="true">
            <Icon name={it.tone === "error" || it.tone === "warn" ? "alert" : it.tone === "ok" ? "check" : "info"} size={15} stroke={2.4} />
          </span>
          <div className="min-w-0 flex-1 self-center">
            <b>{it.title}</b>
            {it.body ? <p>{it.body}</p> : null}
          </div>
          <button type="button" onClick={() => onDismiss(it.id)} aria-label={t("btn.close")} className="toast-x">
            <Icon name="x" size={16} />
          </button>
        </div>
      ))}
    </div>
  );
}

/**
 * @example const { success, error } = useToast(); success("Сохранено");
 */
export function useToast(): ToastApi {
  const v = useContext(Ctx);
  if (!v) throw new Error("useToast must be used inside <ToastProvider>");
  return v;
}
