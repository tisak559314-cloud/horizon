"use client";
import { useEffect, useRef, useState } from "react";
import { fmtDate, useI18n } from "@/lib/i18n";
import { weekdayShort } from "@/lib/engine/dates";
import type { DeadlineInfo, Lang, RoadmapTask } from "@/lib/types";
import { Icon } from "@/components/ui/Icon";
import { countdownTone, cx } from "@/components/ui/utils";
import { assignLanes, timelineModel, type TimelineDot, type TimelineMark, type TimelineModel } from "./helpers";

type T = (k: string, v?: Record<string, string | number>) => string;

/** "2026-11-18" + 10 → "2026-11-28" (UTC, no time zones involved). */
function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** "2026-11-18" → "18.11" */
function dayMonth(iso: string): string {
  return fmtDate(iso).slice(0, 5);
}

/** Days-left colour on the dark panel — the same scale as everywhere else (countdownTone): lime → amber → red. */
const TONE_DARK = { ok: "text-lime", warn: "text-amber", bad: "text-red", overdue: "text-red" } as const;

const LABEL_KEY: Record<TimelineMark["key"], string> = {
  issue: "deal.timeline.issue",
  shipment: "deal.deadlines.short.shipment",
  presentation: "deal.deadlines.short.presentation",
  expiry: "deal.deadlines.short.expiry",
};

/**
 * The mark's second date, one quiet line: «последний день 20.11» under the actual shipment, «лучше до пт 27.11»
 * under a last presentation day that falls on a weekend (only while it is still ahead).
 */
function markSub(m: TimelineMark, t: T, lang: Lang): string | null {
  if (!m.sub) return null;
  if (m.sub.kind === "latest") return t("deal.timeline.latestShipment", { d: dayMonth(m.sub.date) });
  if (m.state !== "upcoming") return null;
  return t("deal.timeline.recommended", { d: `${weekdayShort(m.sub.date, lang)} ${dayMonth(m.sub.date)}` });
}

/** What a mark says under its date: «через 10 дн.», «Выполнено», «Просрочено на 3 дн.», «Истёк», «Отгружено в срок». */
function MarkStatus({ m, t, className }: { m: TimelineMark; t: T; className?: string }) {
  if (m.key === "issue") return null;
  if (m.state === "done")
    return (
      <span className={cx("inline-flex items-center gap-1 font-semibold text-lime", className)}>
        <Icon name="check" size={13} className="flex-none" />
        {m.shipped ? t("deal.timeline.shippedOnTime") : t("deal.deadlines.done")}
      </span>
    );
  if (m.shipped && m.lateBy)
    return <span className={cx("font-semibold text-red", className)}>{t("deal.timeline.shippedLate", { n: m.lateBy })}</span>;
  // the expiry is a date, not a task: once it passed it is muted — the presentation mark already says what matters
  if (m.state === "expired" || m.state === "closed")
    return (
      <span className={cx("font-semibold text-white/55", className)}>
        {t(m.state === "closed" ? "deal.timeline.closed" : "deal.timeline.expired")}
      </span>
    );
  if (m.state === "overdue")
    return <span className={cx("font-semibold text-red", className)}>{t("deal.deadlines.overdueBy", { n: -m.days })}</span>;
  return (
    <span className={cx("font-semibold whitespace-nowrap", TONE_DARK[countdownTone(m.days)], className)}>
      {m.days === 0 ? t("deal.timeline.dueToday") : t("deal.timeline.in", { n: m.days })}
    </span>
  );
}

/** The round marker on the axis: issue = ring, deadline = white with a dark core, done = lime check, missed = red. */
function Marker({ m, size = 22 }: { m: TimelineMark; size?: number }) {
  const s = { width: size, height: size };
  if (m.key === "issue")
    return <span className="block rounded-full border-[2.5px] border-white bg-dark" style={{ width: size - 6, height: size - 6 }} />;
  if (m.state === "done")
    return (
      <span className="grid place-items-center rounded-full bg-lime text-ink" style={s}>
        <Icon name="check" size={Math.round(size * 0.55)} />
      </span>
    );
  if (m.state === "closed" || m.state === "expired")
    return <span className="block rounded-full border-[2.5px] border-white/45 bg-white/25" style={{ width: size - 6, height: size - 6 }} />;
  if (m.state === "overdue")
    return (
      <span className="grid place-items-center rounded-full bg-red text-white" style={s}>
        <Icon name="x" size={Math.round(size * 0.55)} />
      </span>
    );
  return (
    <span className="grid place-items-center rounded-full bg-white" style={s}>
      <span className="rounded-full bg-dark" style={{ width: size * 0.38, height: size * 0.38 }} />
    </span>
  );
}

/**
 * «Сроки по аккредитиву»: the LC on one axis — issue → latest shipment → last presentation day → expiry — with
 * done tasks and other hard deadlines as dots and a «Сегодня» marker. Wide screens: a horizontal scale with
 * labels in lanes so they never overlap; phones: the same events as a vertical list.
 * Below: the weekend note and «Как посчитаны даты». Dates come only from computeDeadlines and the roadmap.
 */
export function DeadlinesPanel({
  deadlines,
  today,
  tasks,
  issueDate = null,
  actualShipment = null,
}: {
  deadlines: DeadlineInfo;
  today: string;
  tasks: RoadmapTask[];
  /** LC issue date (terms) — the start of the scale. */
  issueDate?: string | null;
  /** actual shipment date from the transport document (actualShipmentDate) — the «Отгрузка» mark stands there */
  actualShipment?: string | null;
}) {
  const { t, lang } = useI18n();
  const model = timelineModel(deadlines, issueDate, tasks, today, actualShipment);
  const shifted =
    deadlines.recommendedPresentationDate && deadlines.recommendedPresentationDate !== deadlines.lastPresentationDate
      ? deadlines.recommendedPresentationDate
      : null;
  const lastStr = deadlines.lastPresentationDate ? fmtDate(deadlines.lastPresentationDate) : null;
  const presentationMark = model?.marks.find((m) => m.key === "presentation");
  // the lime weekend note only while the presentation is still ahead; then (and only then) the engine's own
  // weekend warning would repeat it — otherwise that warning stays in «Как посчитаны даты» and explains the dates
  const showWeekend = !!shifted && !!lastStr && (!presentationMark || presentationMark.state === "upcoming");
  const warnings = showWeekend ? deadlines.warnings.filter((w) => !w.startsWith(lastStr!)) : deadlines.warnings;
  const doneTasks = model?.dots.filter((d) => d.done).reduce((a, d) => a + d.titles.length, 0) ?? 0;
  const hardTasks = model?.dots.filter((d) => !d.done).reduce((a, d) => a + d.titles.length, 0) ?? 0;

  // the basis line is rebuilt from the numbers, so it reads in the interface language
  const ship = deadlines.shipmentDate;
  const n = deadlines.presentationPeriodDays;
  const basis = ship
    ? deadlines.limitingFactor === "expiry" && deadlines.expiryDate
      ? t("deal.deadlines.basisExpiry", { ship: dayMonth(ship), n, raw: dayMonth(addDays(ship, n)), expiry: dayMonth(deadlines.expiryDate) })
      : t("deal.deadlines.basisPeriod", { ship: dayMonth(ship), n, raw: dayMonth(addDays(ship, n)) })
    : null;
  const periodNote =
    deadlines.presentationPeriodSource === "ucp_default" ? t("deal.deadlines.periodUcp", { n }) : t("deal.deadlines.periodLc", { n });

  return (
    <section className="panel bg-dark p-4 text-white sm:p-5 md:px-7 md:pt-6 md:pb-4" aria-labelledby="deadlines-h">
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 md:mb-2">
        <h2 id="deadlines-h" className="h3 text-white">
          {t("deal.deadlines.title")}
        </h2>
        {model && (doneTasks > 0 || hardTasks > 0) ? (
          // what the small dots on the axis are — always visible, the names are on hover / focus
          <p className="m-0 hidden flex-wrap items-center gap-x-4 gap-y-1 text-[0.8rem] font-semibold text-white/70 md:flex">
            {doneTasks > 0 ? (
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full border-[1.5px] border-dark bg-lime" aria-hidden="true" />
                {t("deal.timeline.tasksDone", { n: doneTasks })}
              </span>
            ) : null}
            {hardTasks > 0 ? (
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full border-[1.5px] border-dark bg-white" aria-hidden="true" />
                {t("deal.timeline.hardN", { n: hardTasks })}
              </span>
            ) : null}
          </p>
        ) : null}
      </div>

      {model ? (
        <>
          <div className="hidden md:block">
            <HorizontalScale model={model} t={t} lang={lang} />
          </div>
          <div className="md:hidden">
            <VerticalScale model={model} t={t} lang={lang} periodNote={periodNote} />
          </div>
        </>
      ) : (
        <p className="m-0 mt-2 text-[0.9rem] text-white/75">{t("deal.deadlines.unknown")}</p>
      )}

      {showWeekend && shifted && deadlines.lastPresentationDate ? (
        <p className="mt-4 mb-0 flex items-start gap-2 rounded-field bg-lime px-3 py-2.5 text-[0.85rem] font-semibold text-ink">
          <Icon name="calendar" size={16} className="mt-0.5 flex-none" />
          {t("deal.deadlines.weekend", { last: fmtDate(deadlines.lastPresentationDate), rec: fmtDate(shifted) })}
        </p>
      ) : null}
      {basis || warnings.length > 0 ? (
        <details className="group mt-1">
          <summary className="inline-flex min-h-10 cursor-pointer list-none items-center gap-1.5 rounded-pill text-[0.85rem] font-semibold text-white/80 hover:text-white [&::-webkit-details-marker]:hidden">
            <Icon name="chevron-down" size={16} className="transition-transform group-open:rotate-180" />
            {t("deal.deadlines.why")}
            {warnings.length > 0 ? (
              <span className="ml-1 inline-flex items-center gap-1 text-amber">
                <Icon name="alert" size={14} />
                {warnings.length}
              </span>
            ) : null}
          </summary>
          {basis ? (
            <p className="mt-1 mb-0 text-[0.85rem] leading-relaxed text-white/75 tabular-nums">
              {basis} · {periodNote}
            </p>
          ) : null}
          {warnings.length > 0 ? (
            <ul className="mt-2 mb-0 grid gap-1.5 pl-0 text-[0.85rem] text-amber" style={{ listStyle: "none" }}>
              {warnings.map((w, i) => (
                <li key={i} className="flex items-start gap-2">
                  <Icon name="alert" size={15} className="mt-0.5 flex-none" />
                  <span>{w}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </details>
      ) : null}
    </section>
  );
}

/* ───────── wide screens: one horizontal axis ───────── */

const LABEL_W = 150; // px, every mark label
const LANE_H = 60; // px between label lanes
const TOP = 46; // px above the axis: the «Сегодня» pill and the window label
const PILL_HALF = 72; // half of the «Сегодня» pill, to keep it inside the scale

function HorizontalScale({ model, t, lang }: { model: TimelineModel; t: T; lang: Lang }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(1000);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setWidth(el.clientWidth || 1000);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const x = (p: number) => p * width;
  const lanes = assignLanes(
    model.marks.map((m) => x(m.pos)),
    LABEL_W,
    width,
  );
  const laneCount = Math.max(1, ...lanes.map((l) => l.lane + 1));
  // a mark with a second date line is one line taller
  const laneH = model.marks.some((m) => markSub(m, t, lang)) ? LANE_H + 18 : LANE_H;
  const height = TOP + 16 + laneCount * laneH;
  const todayX = x(model.today.pos);
  const pillCenter = Math.min(Math.max(todayX, PILL_HALF), width - PILL_HALF);
  const win = model.window;
  const winCenter = win ? x((win.from + win.to) / 2) : 0;
  const winWide = win ? x(win.to) - x(win.from) : 0;
  // the window label sits above the axis — only when it has room and does not meet the «Сегодня» pill
  const showWinLabel = !!win && winWide >= 70 && Math.abs(winCenter - pillCenter) > PILL_HALF + 80;
  const elapsed = Math.max(0, Math.min(width, todayX));

  return (
    <div ref={ref} className="relative mt-1" style={{ height }} role="img" aria-label={t("deal.timeline.label")}>
      {/* axis: the elapsed part brighter */}
      <span className="absolute right-0 left-0 h-1 rounded-pill bg-white/15" style={{ top: TOP - 2 }} aria-hidden="true" />
      <span className="absolute left-0 h-1 rounded-pill bg-white/55" style={{ top: TOP - 2, width: elapsed }} aria-hidden="true" />

      {/* presentation window: shipment → last presentation day */}
      {win ? (
        <>
          <span
            className="absolute rounded-pill border border-dashed border-white/40 bg-white/[0.07]"
            style={{ top: TOP - 9, height: 18, left: x(win.from), width: Math.max(6, x(win.to) - x(win.from)) }}
            aria-hidden="true"
          />
          {showWinLabel ? (
            <span
              className="absolute -translate-x-1/2 text-[0.75rem] font-semibold whitespace-nowrap text-white/70"
              style={{ top: TOP - 34, left: winCenter }}
            >
              {t("deal.timeline.window", { n: win.days })}
            </span>
          ) : null}
        </>
      ) : null}

      {/* task dots */}
      {model.dots.map((d) => (
        <Dot key={d.date} d={d} left={x(d.pos)} t={t} />
      ))}

      {/* today */}
      <span className="absolute w-0.5 rounded-pill bg-lime" style={{ left: todayX - 1, top: TOP - 22, height: 34 }} aria-hidden="true" />
      <span
        className="absolute inline-flex h-7 -translate-x-1/2 items-center gap-1 rounded-pill border-[1.5px] border-ink bg-lime px-3 font-display text-[0.75rem] font-bold whitespace-nowrap text-ink tabular-nums"
        style={{ top: TOP - 44, left: pillCenter }}
      >
        {model.today.clamped === "before" ? <Icon name="arrow-left" size={12} /> : null}
        {t("deal.timeline.today")} · {dayMonth(model.today.date)}
        {model.today.clamped === "after" ? <Icon name="arrow-right" size={12} /> : null}
      </span>

      {/* marks + labels */}
      {model.marks.map((m, i) => {
        const l = lanes[i];
        const top = TOP + 16 + l.lane * laneH;
        const sub = markSub(m, t, lang);
        return (
          <div key={m.key}>
            <span className="absolute z-[2] -translate-x-1/2 -translate-y-1/2" style={{ left: x(m.pos), top: TOP }} aria-hidden="true">
              <Marker m={m} />
            </span>
            {l.lane > 0 ? (
              <span className="absolute w-px bg-white/25" style={{ left: x(m.pos), top: TOP + 12, height: top - TOP - 14 }} aria-hidden="true" />
            ) : null}
            <div
              className={cx(
                "absolute grid gap-0.5 leading-tight",
                l.align === "center" ? "text-center" : l.align === "end" ? "text-right" : "text-left",
              )}
              style={{ left: l.left, top, width: LABEL_W }}
            >
              <span className="text-[0.8rem] font-semibold text-white/70">{t(LABEL_KEY[m.key])}</span>
              <span className="font-display text-[1rem] font-bold tracking-[-0.01em] tabular-nums">{fmtDate(m.date)}</span>
              <MarkStatus m={m} t={t} className="text-[0.85rem]" />
              {sub ? <span className="text-[0.75rem] font-semibold text-white/60 tabular-nums">{sub}</span> : null}
            </div>
          </div>
        );
      })}

      {/* the scale as text for screen readers */}
      <ol className="sr-only">
        {model.marks.map((m) => (
          <li key={m.key}>
            {t(LABEL_KEY[m.key])}: {fmtDate(m.date)}
          </li>
        ))}
        <li>
          {t("deal.timeline.today")}: {fmtDate(model.today.date)}
        </li>
      </ol>
    </div>
  );
}

/** A done task (lime) or another hard deadline (white) on the axis; hover or focus shows what it is. */
function Dot({ d, left, t }: { d: TimelineDot; left: number; t: T }) {
  const label = `${d.done ? t("deal.timeline.legendDone") : t("deal.roadmap.hard")} · ${fmtDate(d.date)}: ${d.titles.join("; ")}`;
  return (
    <span
      tabIndex={0}
      aria-label={label}
      className="group absolute z-[1] grid h-6 w-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-lime"
      style={{ left, top: TOP }}
    >
      <span
        className={cx(
          "block h-2.5 w-2.5 rounded-full border-[1.5px] border-dark",
          d.done ? "bg-lime" : "bg-white",
          d.titles.length > 1 && "h-3 w-3",
        )}
      />
      <span className="pointer-events-none absolute bottom-full left-1/2 z-[3] mb-1.5 hidden w-max max-w-[16rem] -translate-x-1/2 rounded-field bg-white px-2.5 py-1.5 text-left text-[0.78rem] leading-snug font-semibold text-ink shadow-[var(--shadow)] group-hover:block group-focus-visible:block">
        <span className="block text-ink-3 tabular-nums">{fmtDate(d.date)}</span>
        {d.titles.map((ti, i) => (
          <span key={i} className="block">
            {ti}
          </span>
        ))}
      </span>
    </span>
  );
}

/* ───────── phones: the same events as a list ───────── */

type Row =
  | { kind: "mark"; m: TimelineMark }
  | { kind: "today"; date: string }
  | { kind: "dots"; dots: TimelineDot[] };

function VerticalScale({ model, t, lang, periodNote }: { model: TimelineModel; t: T; lang: Lang; periodNote: string }) {
  // marks, today and the dots between them in date order; dots between two marks fold into one row
  const events: Array<{ pos: number; order: number; row: Row }> = [
    ...model.marks.map((m, i) => ({ pos: m.pos, order: i * 3, row: { kind: "mark", m } as Row })),
    { pos: model.today.pos, order: 1, row: { kind: "today", date: model.today.date } as Row },
    ...model.dots.map((d) => ({ pos: d.pos, order: 2, row: { kind: "dots", dots: [d] } as Row })),
  ].sort((a, b) => a.pos - b.pos || a.order - b.order);
  const rows: Row[] = [];
  for (const e of events) {
    const prev = rows[rows.length - 1];
    if (e.row.kind === "dots" && prev?.kind === "dots") prev.dots.push(...e.row.dots);
    else rows.push(e.row.kind === "dots" ? { kind: "dots", dots: [...e.row.dots] } : e.row);
  }

  return (
    <ol className="m-0 mt-3 grid p-0" style={{ listStyle: "none" }} aria-label={t("deal.timeline.label")}>
      {rows.map((r, i) => {
        const last = i === rows.length - 1;
        const rail = (
          <span className="relative flex justify-center self-stretch" aria-hidden="true">
            {i > 0 ? <span className="absolute top-0 h-1/2 w-0.5 bg-white/20" /> : null}
            {!last ? <span className="absolute top-1/2 bottom-0 w-0.5 bg-white/20" /> : null}
            <span className="relative z-[1] self-center">
              {r.kind === "mark" ? (
                <Marker m={r.m} size={20} />
              ) : r.kind === "today" ? (
                <span className="block h-3 w-3 rotate-45 rounded-[3px] border-[1.5px] border-ink bg-lime" />
              ) : (
                <span className="block h-2.5 w-2.5 rounded-full border-[1.5px] border-dark bg-lime" />
              )}
            </span>
          </span>
        );
        if (r.kind === "today")
          return (
            <li key="today" className="grid min-h-11 grid-cols-[1.75rem_minmax(0,1fr)] items-center gap-x-3">
              {rail}
              <span className="w-fit rounded-pill border-[1.5px] border-ink bg-lime px-3 py-1 font-display text-[0.78rem] font-bold text-ink tabular-nums">
                {t("deal.timeline.today")} · {fmtDate(r.date)}
              </span>
            </li>
          );
        if (r.kind === "dots") {
          const done = r.dots.filter((d) => d.done).flatMap((d) => d.titles);
          const hard = r.dots.filter((d) => !d.done).flatMap((d) => d.titles);
          return (
            <li key={`dots-${i}`} className="grid min-h-9 grid-cols-[1.75rem_minmax(0,1fr)] items-center gap-x-3">
              {rail}
              <span className="py-1 text-[0.8rem] text-white/65">
                {done.length ? t("deal.timeline.tasksDone", { n: done.length }) : null}
                {done.length && hard.length ? " · " : null}
                {hard.length ? hard.join("; ") : null}
              </span>
            </li>
          );
        }
        const m = r.m;
        const sub = markSub(m, t, lang);
        return (
          <li key={m.key} className="grid grid-cols-[1.75rem_minmax(0,1fr)_auto] items-center gap-x-3 py-2">
            {rail}
            <span className="min-w-0">
              <span className="block text-[0.8rem] font-semibold text-white/70">{t(LABEL_KEY[m.key])}</span>
              <span className="block font-display text-[0.98rem] font-bold tabular-nums">{fmtDate(m.date)}</span>
              {sub ? <span className="block text-[0.75rem] font-semibold text-white/60 tabular-nums">{sub}</span> : null}
              {m.key === "presentation" ? <span className="block text-[0.75rem] text-white/55">{periodNote}</span> : null}
            </span>
            <MarkStatus m={m} t={t} className="text-right text-[0.85rem]" />
          </li>
        );
      })}
    </ol>
  );
}
