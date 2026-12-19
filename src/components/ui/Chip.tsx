"use client";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Icon } from "./Icon";
import { cx } from "./utils";

export interface ChipProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className"> {
  /** Selected chips are black with white text (aria-pressed). */
  selected?: boolean;
  /** Small counter after the label. */
  count?: number | string;
  /**
   * Multi-select look: a selected chip turns lime with a check and an ink outline (several can be on at once).
   * Without it a selected chip is solid black — for single-choice filters.
   */
  multi?: boolean;
  className?: string;
  children?: ReactNode;
}

/**
 * White pill toggle, 40px. Use for filters (one black chip at a time) and multi-select options (`multi`: lime + check).
 * @example <Chip multi selected={days.includes(7)} onClick={() => toggle(7)}>7 дн.</Chip>
 */
export function Chip({ selected = false, count, multi = false, className, children, type = "button", ...rest }: ChipProps) {
  return (
    <button type={type} className={cx("chip", multi && "chip-multi", className)} aria-pressed={selected} {...rest}>
      {multi && selected ? <Icon name="check" size={15} stroke={2.6} /> : null}
      {children}
      {count !== undefined && <span className="count tabular-nums">{count}</span>}
    </button>
  );
}

/** Row of chips with an accessible group label. Wraps; with `scroll` it stays one line and scrolls sideways on phones. */
export function ChipGroup({ label, children, className, scroll }: { label: string; children: ReactNode; className?: string; scroll?: boolean }) {
  return (
    <div role="group" aria-label={label} className={cx("chips", scroll && "chips-scroll", className)}>
      {children}
    </div>
  );
}
