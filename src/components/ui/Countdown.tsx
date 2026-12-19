"use client";
import { useMemo } from "react";
import { fmtDate, useT } from "@/lib/i18n";
import { countdownTone, cx, daysBetween, tashkentToday } from "./utils";

const TONE_CLASS = { ok: "pill-ok", warn: "pill-warn", bad: "pill-bad", overdue: "pill-overdue" } as const;

export interface CountdownProps {
  /** Deadline, YYYY-MM-DD. */
  date: string;
  /** Today, YYYY-MM-DD. Defaults to today in Asia/Tashkent. */
  today?: string;
  /** Optional prefix label, e.g. "Отгрузка". */
  label?: string;
  /** Also show the date "20.11.2026" after the countdown. */
  showDate?: boolean;
  size?: "m" | "l";
  className?: string;
}

/**
 * Days-left pill: «через 10 дн.» — mint > 10, amber 4–10, red 0–3, red-outlined «просрочено N дн.».
 * @example <Countdown date={deal.nextDeadline.date} label={deal.nextDeadline.title} />
 */
export function Countdown({ date, today, label, showDate, size = "m", className }: CountdownProps) {
  const t = useT();
  const now = useMemo(() => today ?? tashkentToday(), [today]);
  const n = daysBetween(now, date);
  if (Number.isNaN(n)) return null;
  const tone = countdownTone(n);
  const text = n < 0 ? t("common.overdue", { n: -n }) : n === 0 ? t("common.today") : n === 1 ? t("common.tomorrow") : t("common.inDays", { n });
  return (
    <span className={cx("pill", size === "l" && "pill-l", TONE_CLASS[tone], className)} title={fmtDate(date)}>
      <span className="dot" aria-hidden="true" />
      {label ? <span className="font-semibold opacity-80">{label} ·</span> : null}
      <span>{text}</span>
      {showDate ? <span className="font-medium opacity-75">· {fmtDate(date)}</span> : null}
    </span>
  );
}
