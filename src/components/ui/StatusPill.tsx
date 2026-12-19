"use client";
import type { FindingStatus, Severity } from "@/lib/types";
import { useT } from "@/lib/i18n";
import { cx } from "./utils";

const STATUS_CLASS: Record<FindingStatus, string> = {
  ok: "pill-ok",
  discrepancy: "pill-bad",
  needs_review: "pill-warn",
  not_applicable: "pill-na",
};

/**
 * Finding status pill, localized: Совпадает (mint) · Расхождение (red) · Нужна проверка (amber) · Не применяется (gray).
 * @param solid stronger filled variant for headers.
 */
export function StatusPill({ status, size = "m", solid, className }: { status: FindingStatus; size?: "m" | "l"; solid?: boolean; className?: string }) {
  const t = useT();
  const solidCls = solid ? { ok: "pill-solid-ok", discrepancy: "pill-solid-bad", needs_review: "pill-solid-warn", not_applicable: "pill-na" }[status] : STATUS_CLASS[status];
  return (
    <span className={cx("pill", size === "l" && "pill-l", solidCls, className)}>
      <span className="dot" aria-hidden="true" />
      {t(`status.${status}`)}
    </span>
  );
}

export type DotLevel = Severity | "warning";

const DOT_COLOR: Record<DotLevel, string> = {
  critical: "var(--red)",
  major: "var(--amber)",
  warning: "var(--amber)",
  minor: "var(--blue)",
  info: "#b9bfcd",
};

/**
 * Severity dot with a thin black ring. Accepts finding Severity or notification severity ("critical" | "warning" | "info").
 * The label is announced to screen readers (localized via severity.* / notif.severity.*).
 */
export function SeverityDot({ severity, size = 10, className }: { severity: DotLevel; size?: number; className?: string }) {
  const t = useT();
  const label = severity === "warning" ? t("notif.severity.warning") : t(`severity.${severity}`);
  return (
    <span
      className={cx("sev-dot", className)}
      style={{ width: size, height: size, background: DOT_COLOR[severity] }}
      role="img"
      aria-label={label}
      title={label}
    />
  );
}
