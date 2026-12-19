"use client";
import { useSyncExternalStore } from "react";
import { useT } from "@/lib/i18n";
import type { DealDetail } from "@/lib/types";
import { Icon } from "@/components/ui/Icon";
import { cx } from "@/components/ui/utils";
import {
  countTicks,
  MANUAL_CHECKS_EVENT,
  manualChecksKey,
  readinessSteps,
  type ReadinessStep,
  type ReadinessStepId,
} from "./helpers";

type T = (k: string, v?: Record<string, string | number>) => string;

function subscribe(cb: () => void): () => void {
  window.addEventListener(MANUAL_CHECKS_EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(MANUAL_CHECKS_EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

/** Ticked manual checks of a run, read from localStorage (null on the server). */
function useManualTicks(runId: string | null): number {
  const raw = useSyncExternalStore(
    subscribe,
    () => {
      if (!runId) return null;
      try {
        return window.localStorage.getItem(manualChecksKey(runId));
      } catch {
        return null;
      }
    },
    () => null,
  );
  return countTicks(raw);
}

export function stepStatus(s: ReadinessStep, t: T, hasLc = true, short = false): string {
  switch (s.id) {
    case "lc":
      return t(
        `deal.ready.lc.${s.note === "confirmed" ? "confirmed" : s.note === "unconfirmed" ? "unconfirmed" : "none"}`,
      );
    case "docs":
      if (s.note !== "count")
        return hasLc ? t("deal.ready.docs.none") : t("deal.ready.docs.afterLc");
      return short ? t("common.of", { a: s.a ?? 0, b: s.b ?? 0 }) : t("deal.ready.docs.count", { a: s.a ?? 0, b: s.b ?? 0 });
    case "run":
      return t(
        `deal.ready.run.${s.note === "fresh" ? "fresh" : s.note === "stale" ? "stale" : "noRun"}`,
      );
    case "open":
      if (s.note === "noRun") return t("deal.ready.open.noRun");
      return s.a
        ? t("deal.ready.open.count", { n: s.a })
        : t("deal.ready.open.zero");
    case "manual":
      if (s.note === "noRun") return t("deal.ready.open.noRun");
      if (!s.b) return t("deal.ready.manual.none");
      return short ? t("common.of", { a: s.a ?? 0, b: s.b }) : t("deal.ready.manual.count", { a: s.a ?? 0, b: s.b });
  }
}

/**
 * «Готовность к подаче» on the overview: a five-segment bar. Done = lime, the next step = black, the rest = empty.
 * Every unfinished step leads to the place where it is done — except the one that is the header's black action:
 * that step is plain text here, so the same action is not offered twice. Below 1280 px the labels are short so the
 * five columns keep one height. Phones: the bar and the next step as one row.
 */
export function Readiness({
  detail,
  onGo,
  primaryStep = null,
  className,
}: {
  detail: DealDetail;
  onGo: (step: ReadinessStepId) => void;
  /** The step the header's black button already does (no link here). */
  primaryStep?: ReadinessStepId | null;
  className?: string;
}) {
  const t = useT();
  const ticks = useManualTicks(detail.latestRun?.id ?? null);
  const steps = readinessSteps(detail, ticks);
  const done = steps.filter((s) => s.state === "done").length;
  const next = steps.find((s) => s.state !== "done") ?? null;
  const hasLc = !!detail.lc;

  return (
    <section
      className={cx("no-print grid min-w-0 content-start gap-3 rounded-card-l border border-line bg-paper p-4 md:p-5", className)}
      aria-labelledby="ready-h"
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="ready-h" className="m-0 font-display text-[0.92rem] font-bold tracking-[-0.02em]">
          {t("deal.ready.title")}
        </h2>
        <span className="num text-[1.2rem]" aria-label={t("common.of", { a: done, b: steps.length })}>
          {done}
          <span className="text-ink-3">/{steps.length}</span>
        </span>
      </div>

      <ol className="m-0 grid grid-cols-5 gap-1.5 p-0 md:gap-2" style={{ listStyle: "none" }}>
        {steps.map((s) => {
          const isNext = next?.id === s.id;
          const label = t(`deal.ready.step.${s.id}`);
          const labelShort = t(`deal.ready.stepShort.${s.id}`);
          const status = stepStatus(s, t, hasLc);
          const statusShort = stepStatus(s, t, hasLc, true);
          const linked = s.state !== "done" && s.id !== primaryStep;
          const bar = (
            <span
              aria-hidden="true"
              className={cx(
                "block h-2 rounded-pill",
                s.state === "done"
                  ? "bg-lime shadow-[inset_0_0_0_1.5px_var(--ink)]"
                  : isNext
                    ? "bg-ink"
                    : "bg-[rgba(10,11,16,0.08)]",
              )}
            />
          );
          const body = (
            <>
              {bar}
              <span className="mt-2.5 hidden items-center gap-1.5 text-[0.8rem] leading-tight font-bold md:flex">
                <span className="min-w-0 truncate xl:hidden">{labelShort}</span>
                <span className="hidden min-w-0 break-words xl:inline">{label}</span>
                {s.state === "done" ? <Icon name="check" size={14} className="flex-none text-mint" /> : null}
              </span>
              <span
                className={cx(
                  "mt-0.5 hidden text-[0.78rem] leading-snug md:block",
                  s.state !== "done" && isNext ? "font-semibold text-ink" : "text-ink-3",
                )}
              >
                <span className="xl:hidden">{statusShort}</span>
                <span className="hidden xl:inline">{status}</span>
                {linked ? <span aria-hidden="true"> →</span> : null}
              </span>

            </>
          );
          return (
            <li key={s.id} className="min-w-0">
              {/* phones: the bar only — the row under it is the one way forward */}
              <div className="md:hidden">{bar}</div>
              {linked ? (
                <button
                  type="button"
                  onClick={() => onGo(s.id)}
                  className="-m-1.5 hidden w-[calc(100%+0.75rem)] rounded-field p-1.5 text-left transition-colors hover:bg-bg-2 md:block"
                  aria-label={`${label}: ${status}`}
                >
                  {body}
                </button>
              ) : (
                <div className="hidden md:block" title={s.state !== "done" ? `${label}: ${status}` : undefined}>
                  {body}
                </div>
              )}
            </li>
          );
        })}
      </ol>

      <ol className="sr-only md:hidden">
        {steps.map((s, i) => (
          <li key={s.id}>
            {String(i + 1).padStart(2, "0")} {t(`deal.ready.step.${s.id}`)}: {stepStatus(s, t, hasLc)}
          </li>
        ))}
      </ol>
      {/* phones: the next step as one row — a link, or plain text when the header's black button already does it */}
      <div className="md:hidden">
        {next ? (
          next.id === primaryStep ? (
            <p className="m-0 flex min-h-10 items-center gap-2.5 text-[0.85rem] font-semibold text-ink">
              <StepNo n={steps.indexOf(next) + 1} />
              <span className="min-w-0 flex-1">
                {t(`deal.ready.step.${next.id}`)} · <span className="font-normal text-ink-2">{stepStatus(next, t, hasLc)}</span>
              </span>
            </p>
          ) : (
            <button
              type="button"
              onClick={() => onGo(next.id)}
              className="flex min-h-11 w-full items-center gap-2.5 rounded-pill border-[1.5px] border-ink bg-paper px-3 py-2 text-left text-[0.85rem] font-semibold text-ink"
            >
              <span className="sr-only">{t("deal.ready.next")}:</span>
              <StepNo n={steps.indexOf(next) + 1} />
              <span className="min-w-0 flex-1">
                {t(`deal.ready.step.${next.id}`)} · <span className="font-normal text-ink-2">{stepStatus(next, t, hasLc)}</span>
              </span>
              <Icon name="arrow-right" size={16} className="flex-none" />
            </button>
          )
        ) : (
          <p className="m-0 flex items-center gap-2 rounded-pill border-[1.5px] border-ink bg-lime px-4 py-2 text-[0.85rem] font-semibold">
            <Icon name="check" size={16} className="flex-none" />
            {t("deal.ready.all")}
          </p>
        )}
      </div>
      {!next ? (
        <p className="m-0 hidden w-fit items-center gap-2 rounded-pill border-[1.5px] border-ink bg-lime px-4 py-1.5 text-[0.85rem] font-semibold md:flex">
          <Icon name="check" size={16} className="flex-none" />
          {t("deal.ready.all")}
        </p>
      ) : null}
    </section>
  );
}

function StepNo({ n }: { n: number }) {
  return (
    <span
      className="grid h-6 w-6 flex-none place-items-center rounded-full border-[1.5px] border-ink bg-lime font-display text-[0.75rem] font-bold text-ink"
      aria-hidden="true"
    >
      {n}
    </span>
  );
}
