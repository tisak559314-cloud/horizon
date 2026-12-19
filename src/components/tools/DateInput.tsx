"use client";
/**
 * Date field in the app's own format «дд.мм.гггг» (the native date input shows the browser locale, e.g. mm/dd/yyyy).
 * Typing digits inserts the dots; a complete valid date is passed up as ISO "2026-11-20", anything else as typed
 * (the form reports it as a wrong date on submit). The calendar button opens the native picker.
 */
import { useRef, type InputHTMLAttributes } from "react";
import { Icon } from "@/components/ui/Icon";
import { cx } from "@/components/ui/utils";
import { dmyToIso, isoToDmy, maskDmy } from "./format";

export interface DateInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type"> {
  /** ISO date or a half-typed text. */
  value: string;
  onChange: (v: string) => void;
  pickLabel: string;
}

export function DateInput({ value, onChange, pickLabel, className, ...rest }: DateInputProps) {
  const pick = useRef<HTMLInputElement>(null);
  const shown = /^\d{4}-\d{2}-\d{2}$/.test(value) ? isoToDmy(value) : value;
  return (
    <div className="input-wrap has-action">
      <input
        {...rest}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        maxLength={10}
        className={cx("input tabular-nums", className)}
        value={shown}
        onChange={(e) => {
          const masked = maskDmy(e.target.value);
          onChange(dmyToIso(masked) ?? masked);
        }}
      />
      <button
        type="button"
        className="input-action"
        aria-label={pickLabel}
        title={pickLabel}
        onClick={() => {
          const el = pick.current;
          if (!el) return;
          try {
            el.showPicker();
          } catch {
            el.focus();
          }
        }}
      >
        <Icon name="calendar" size={20} />
      </button>
      <input
        ref={pick}
        type="date"
        tabIndex={-1}
        aria-hidden="true"
        className="pointer-events-none absolute right-2 top-1/2 -z-10 h-10 w-10 -translate-y-1/2 opacity-0"
        value={/^\d{4}-\d{2}-\d{2}$/.test(value) ? value : ""}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}
