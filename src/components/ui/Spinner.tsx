import type { CSSProperties } from "react";
import { cx } from "./utils";

/**
 * Spinner in currentColor.
 * @param label accessible text (renders role="status"); omit for decorative spinners inside buttons.
 */
export function Spinner({ size = 20, label, className }: { size?: number; label?: string; className?: string }) {
  return (
    <span
      className={cx("spinner", className)}
      style={{ width: size, height: size }}
      role={label ? "status" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    />
  );
}

/**
 * Loading placeholder block.
 * @example <Skeleton h={120} /> <Skeleton w="60%" h={18} round />
 */
export function Skeleton({ w = "100%", h = 16, round, className, style }: { w?: number | string; h?: number | string; round?: boolean; className?: string; style?: CSSProperties }) {
  return <span className={cx("skeleton", className)} style={{ width: w, height: h, borderRadius: round ? 999 : undefined, ...style }} aria-hidden="true" />;
}

/** Centered spinner with a label for whole-page / block loading states. */
export function LoadingBlock({ label, minHeight = 240 }: { label: string; minHeight?: number }) {
  return (
    <div className="grid place-items-center text-ink-3" style={{ minHeight }}>
      <div className="flex items-center gap-3 font-semibold">
        <Spinner size={22} label={label} />
        <span aria-hidden="true">{label}</span>
      </div>
    </div>
  );
}

export type PageSkeletonShape = "list" | "deal" | "tool" | "form" | "narrow";

/**
 * Body of the /deals list while it loads: the summary row (three figures) and deal cards in the page's grid.
 * Shared by the route skeleton and the page's own data-loading state, so the two never disagree.
 */
export function DealsListSkeleton() {
  return (
    <div className="grid gap-8">
      <div className="deals-sum card card-s">
        {[0, 1, 2].map((i) => (
          <div key={i} className="deals-sum-cell">
            <Skeleton w={120} h={14} />
            <Skeleton w={i === 2 ? 110 : 56} h={34} />
            <Skeleton w={i === 2 ? "70%" : 90} h={14} className="max-sm:hidden" />
          </div>
        ))}
      </div>
      <div className="grid gap-3">
        <Skeleton w={120} h={20} />
        <div className="grid gap-3.5 md:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="card card-s grid gap-4">
              <Skeleton w="34%" h={24} round />
              <div className="grid gap-2">
                <Skeleton w="80%" h={24} />
                <Skeleton w="45%" h={14} />
              </div>
              <Skeleton h={96} />
              <Skeleton w="50%" h={24} round />
              <Skeleton h={8} round />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * Page-shaped placeholder for whole-page loading: the layout keeps its shape instead of a lone spinner,
 * so nothing jumps when data arrives. Shapes: list (title + action + summary + cards, /deals), deal (title, readiness strip,
 * tabs track, two columns), tool (title, tabs, one large card — deal tool routes), form (narrow numbered steps, /deals/new), narrow (narrow list card, /notifications, /settings).
 */
export function PageSkeleton({ label, shape = "list" }: { label: string; shape?: PageSkeletonShape }) {
  if (shape === "deal") {
    return (
      <div className="page pb-10" role="status" aria-label={label} aria-busy="true">
        <div className="grid gap-3 pt-6 pb-4 md:pt-8">
          <Skeleton w={110} h={16} />
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="grid min-w-0 flex-1 gap-2.5">
              <Skeleton w="min(520px, 90%)" h={36} />
              <Skeleton w="min(380px, 70%)" h={16} />
            </div>
            <Skeleton w={200} h={48} round />
          </div>
        </div>
        <div className="card card-s grid gap-3">
          <Skeleton w={180} h={18} />
          <Skeleton h={8} round />
        </div>
        <div className="my-4 md:my-5">
          <Skeleton w="min(760px, 100%)" h={50} round />
        </div>
        <div className="grid gap-3.5 md:grid-cols-2">
          {[0, 1].map((i) => (
            <div key={i} className="card grid gap-4">
              <Skeleton w="55%" h={28} />
              <Skeleton h={14} />
              <Skeleton w="80%" h={14} />
              <Skeleton h={120} />
            </div>
          ))}
        </div>
      </div>
    );
  }
  if (shape === "tool") {
    // deal tools (documents, builder, costs, chat, report): back link, one-line title, tabs, one large card
    return (
      <div className="page pb-10" role="status" aria-label={label} aria-busy="true">
        <div className="grid gap-3 pt-6 pb-4 md:pt-8">
          <Skeleton w={110} h={16} />
          <Skeleton w="min(560px, 90%)" h={34} />
        </div>
        <Skeleton w="min(740px, 100%)" h={48} round />
        <div className="mt-8 grid gap-5">
          <Skeleton w="min(420px, 70%)" h={28} />
          <div className="card grid gap-4">
            <Skeleton w="40%" h={24} />
            <Skeleton w="85%" h={14} />
            <Skeleton w="70%" h={14} />
            <Skeleton h={200} />
          </div>
        </div>
      </div>
    );
  }
  if (shape === "form" || shape === "narrow") {
    return (
      <div className="page-narrow pb-10" role="status" aria-label={label} aria-busy="true">
        <div className="grid gap-3 pt-6 pb-5 md:pt-10 md:pb-7">
          <Skeleton w={90} h={16} />
          <Skeleton w="min(360px, 70%)" h={44} />
        </div>
        {shape === "form" ? (
          <div className="grid gap-4">
            <div className="flex items-center gap-3">
              <Skeleton w={36} h={36} round />
              <Skeleton w={200} h={22} />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <Skeleton h={76} className="rounded-[1.25rem]" />
              <Skeleton h={76} className="rounded-[1.25rem]" />
            </div>
            <div className="card grid gap-4">
              <Skeleton w={120} h={16} />
              <Skeleton h={150} className="rounded-[1.75rem]" />
            </div>
          </div>
        ) : (
          <div className="card card-s grid gap-0 p-0">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="flex items-center gap-3 border-b border-line px-5 py-4 last:border-b-0">
                <Skeleton w={40} h={40} className="rounded-xl" />
                <div className="grid flex-1 gap-2">
                  <Skeleton w="55%" h={16} />
                  <Skeleton w="80%" h={13} />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }
  return (
    <div className="page pb-10" role="status" aria-label={label} aria-busy="true">
      <div className="flex flex-wrap items-end justify-between gap-4 pt-6 pb-5 md:pt-10 md:pb-7">
        <Skeleton w="min(320px, 60%)" h={44} />
        <Skeleton w={180} h={48} round />
      </div>
      <DealsListSkeleton />
    </div>
  );
}
