import { cx } from "./utils";

export interface ProgressBarProps {
  value: number;
  max: number;
  /** Accessible name, e.g. "Задачи выполнены". */
  label: string;
  /** Lime fill (for dark cards). */
  onDark?: boolean;
  className?: string;
}

/** Thin rounded progress bar (black fill; lime on dark). */
export function ProgressBar({ value, max, label, onDark, className }: ProgressBarProps) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div
      className={cx("progress", onDark && "on-dark", className)}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
    >
      <span style={{ width: `${pct}%` }} />
    </div>
  );
}
