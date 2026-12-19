"use client";
import {
  cloneElement,
  isValidElement,
  useId,
  useState,
  type InputHTMLAttributes,
  type ReactElement,
  type ReactNode,
  type Ref,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import { Icon } from "./Icon";
import { cx } from "./utils";

export interface FieldProps {
  label: ReactNode;
  /** Small gray text on the right of the label (e.g. "необязательно"). */
  aside?: ReactNode;
  /** Help text under the control; replaced by the error while there is one (never both: they often say the same). */
  hint?: ReactNode;
  /** Error text under the control; also sets aria-invalid on the child control. */
  error?: ReactNode;
  /** Explicit id for the control; generated when omitted. */
  id?: string;
  className?: string;
  /** A single Input / Select / Textarea (receives id, aria-describedby, aria-invalid). */
  children: ReactNode;
}

/**
 * Label + control + hint/error, wired for accessibility.
 * @example <Field label="Название" hint="Видно только вам"><Input value={v} onChange={…} /></Field>
 */
export function Field({ label, aside, hint, error, id, className, children }: FieldProps) {
  const auto = useId();
  const cid = id ?? `f${auto.replace(/[:«»]/g, "")}`;
  // the error takes the hint's place: one message under the field, and the control is described by the error alone
  const showHint = !!hint && !error;
  const hintId = showHint ? `${cid}-hint` : undefined;
  const errId = error ? `${cid}-err` : undefined;
  const describedBy = [hintId, errId].filter(Boolean).join(" ") || undefined;
  const control = isValidElement(children)
    ? cloneElement(children as ReactElement<Record<string, unknown>>, {
        id: cid,
        "aria-describedby": describedBy,
        "aria-invalid": error ? true : undefined,
      })
    : children;
  return (
    <div className={cx("field", className)}>
      <label className="field-label" htmlFor={cid}>
        <span>{label}</span>
        {aside ? <span className="field-hint">{aside}</span> : null}
      </label>
      {control}
      {showHint ? (
        <span id={hintId} className="field-hint">
          {hint}
        </span>
      ) : null}
      {error ? (
        <span id={errId} className="field-error" role="alert">
          {error}
        </span>
      ) : null}
    </div>
  );
}

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "size"> {
  /** Unit shown inside the field on the right: "USD", "кг", "дн.". */
  suffix?: ReactNode;
  ref?: Ref<HTMLInputElement>;
}

/** 56px text field on bg-2; black outline on focus. */
export function Input({ suffix, className, ref, ...rest }: InputProps) {
  const input = <input ref={ref} className={cx("input", className)} {...rest} />;
  if (suffix === undefined || suffix === null) return input;
  return (
    <div className="input-wrap has-suffix">
      {input}
      <span className="suffix" aria-hidden="true">
        {suffix}
      </span>
    </div>
  );
}

/** Password field with a show/hide eye button inside on the right (the button keeps a 40px target). */
export function PasswordInput({ className, ref, showLabel, hideLabel, ...rest }: Omit<InputProps, "suffix" | "type"> & { showLabel: string; hideLabel: string }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="input-wrap has-action">
      <input ref={ref} type={shown ? "text" : "password"} className={cx("input", className)} {...rest} />
      <button
        type="button"
        className="input-action"
        aria-label={shown ? hideLabel : showLabel}
        aria-pressed={shown}
        onClick={() => setShown((v) => !v)}
      >
        <Icon name={shown ? "eye-off" : "eye"} size={20} />
      </button>
    </div>
  );
}

export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, "size"> {
  /** s = compact 40px select for table rows. */
  size?: "s" | "m";
  ref?: Ref<HTMLSelectElement>;
}

/** Native select styled like Input. Pass <option> children. */
export function Select({ size = "m", className, ref, children, ...rest }: SelectProps) {
  return (
    <select ref={ref} className={cx("select", size === "s" && "select-s", className)} {...rest}>
      {children}
    </select>
  );
}

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  ref?: Ref<HTMLTextAreaElement>;
}

/** Multi-line field styled like Input. */
export function Textarea({ className, ref, ...rest }: TextareaProps) {
  return <textarea ref={ref} className={cx("textarea", className)} {...rest} />;
}

/** Switch (checkbox) with a label. */
export function Toggle({ checked, onChange, label, disabled, id }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; disabled?: boolean; id?: string }) {
  return (
    <label className="toggle" htmlFor={id}>
      <input id={id} type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="tg" aria-hidden="true" />
      <span>{label}</span>
    </label>
  );
}
