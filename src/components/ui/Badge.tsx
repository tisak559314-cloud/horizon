import type { ReactNode } from "react";
import { cx } from "./utils";

export type BadgeTone = "neutral" | "ok" | "warn" | "bad" | "info" | "lime" | "dark";

/**
 * Small pill label. Keep several badges in one row (never stacked).
 * @example <Badge tone="lime">Лучший вариант</Badge>
 */
export function Badge({ tone = "neutral", children, className, title }: { tone?: BadgeTone; children: ReactNode; className?: string; title?: string }) {
  return (
    <span className={cx("badge", tone !== "neutral" && `badge-${tone}`, className)} title={title}>
      {children}
    </span>
  );
}
