"use client";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { useT } from "@/lib/i18n";
import { Icon } from "./Icon";
import { cx } from "./utils";

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children?: ReactNode;
  /** Buttons row at the bottom. */
  footer?: ReactNode;
  /** m = 560px (default), l = 860px. */
  size?: "m" | "l";
  /** Close when clicking the dimmed backdrop (default true). */
  closeOnBackdrop?: boolean;
  className?: string;
}

/**
 * Modal dialog built on native <dialog>.showModal(): focus is trapped by the browser, the page behind is inert,
 * Esc closes (calls onClose), focus returns to the opener.
 * @example <Modal open={o} onClose={() => setO(false)} title="Удалить сделку?" footer={<Button …/>}>…</Modal>
 */
export function Modal({ open, onClose, title, children, footer, size = "m", closeOnBackdrop = true, className }: ModalProps) {
  const t = useT();
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const opener = useRef<Element | null>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      opener.current = document.activeElement;
      d.showModal();
    } else if (!open && d.open) {
      d.close();
      if (opener.current instanceof HTMLElement) opener.current.focus();
    }
  }, [open]);

  useEffect(() => {
    const d = ref.current;
    return () => {
      if (d?.open) d.close();
    };
  }, []);

  return (
    <dialog
      ref={ref}
      className={cx("modal", size === "l" && "modal-l", className)}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (closeOnBackdrop && e.target === e.currentTarget) onClose();
      }}
    >
      {open && (
        <>
          <div className="modal-head">
            <h2 id={titleId} className="h4" style={{ fontSize: "1.15rem" }}>
              {title}
            </h2>
            <button type="button" className="round-btn" onClick={onClose} aria-label={t("btn.close")}>
              <Icon name="x" size={18} />
            </button>
          </div>
          <div className="modal-body">{children}</div>
          {footer ? <div className="modal-foot">{footer}</div> : null}
        </>
      )}
    </dialog>
  );
}
