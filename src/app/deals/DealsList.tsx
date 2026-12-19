"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api-client";
import { fmtDate, useT } from "@/lib/i18n";
import type { DealMode, DealSummary } from "@/lib/types";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Chip, ChipGroup } from "@/components/ui/Chip";
import { Countdown } from "@/components/ui/Countdown";
import { Icon } from "@/components/ui/Icon";
import { PageHeader } from "@/components/ui/PageHeader";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { DealsListSkeleton } from "@/components/ui/Spinner";
import { countdownTone, cx, daysBetween, noBreakRefs, tashkentToday } from "@/components/ui/utils";
import { RequireAuth } from "@/components/shell/RequireAuth";
import { ModeChoice } from "@/components/shell/ModeChoice";
import { useStartDemo } from "@/components/shell/useStartDemo";
import { dealFilterFromQuery, overdueOf, sortDealsByDeadline } from "@/components/shell/format";

type Filter = "all" | DealMode;

export function DealsList() {
  return (
    <RequireAuth>
      <Deals />
    </RequireAuth>
  );
}

function Deals() {
  const t = useT();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const { start, busy } = useStartDemo();
  const [deals, setDeals] = useState<DealSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // the filter lives in the address: reload, Back and a shared link keep the same list
  const filter: Filter = dealFilterFromQuery(params.get("mode"));
  const setFilter = (f: Filter) => router.replace(f === "all" ? pathname : `${pathname}?mode=${f}`, { scroll: false });

  const load = useCallback(
    () =>
      api<{ deals: DealSummary[] }>("/api/deals").then(
        (r) => {
          setError(null);
          setDeals(r.deals ?? []);
        },
        (e: unknown) => setError(e instanceof Error ? e.message : t("common.error")),
      ),
    [t],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const sorted = useMemo(() => (deals ? sortDealsByDeadline(deals) : null), [deals]);
  const counts = useMemo(() => {
    const c = { all: deals?.length ?? 0, check: 0, roadmap: 0 };
    for (const d of deals ?? []) c[d.mode]++;
    return c;
  }, [deals]);
  // the filter row appears only when it can actually narrow the list
  const showFilter = counts.check > 0 && counts.roadmap > 0;
  const active = showFilter ? filter : "all";
  const visible = sorted?.filter((d) => active === "all" || d.mode === active) ?? null;

  const demoButtons = (
    <>
      <Button size="s" variant="white" icon="sparkle" loading={busy === "check"} disabled={busy !== null} onClick={() => void start("check")}>
        {t("deals.demoCheck")}
      </Button>
      <Button size="s" variant="white" icon="sparkle" loading={busy === "roadmap"} disabled={busy !== null} onClick={() => void start("roadmap")}>
        {t("deals.demoRoadmap")}
      </Button>
    </>
  );

  return (
    <div className="page pb-10">
      <PageHeader
        title={t("deals.title")}
        actions={
          // a new user chooses between the two tiles below — one entry point, not two
          deals && deals.length === 0 ? undefined : (
            <Button href="/deals/new" variant="dark" icon="plus">
              {t("deals.new")}
            </Button>
          )
        }
      />

      {error && (
        <div className="notice notice-bad mb-6 flex-wrap items-center justify-between" role="alert">
          <span className="inline-flex items-center gap-2">
            <Icon name="alert" size={18} />
            {error}
          </span>
          <Button size="s" onClick={() => void load()} icon="refresh">
            {t("btn.retry")}
          </Button>
        </div>
      )}

      {deals === null && !error && <DealsSkeleton label={t("common.loading")} />}

      {deals && deals.length === 0 && (
        <section aria-labelledby="empty-h" className="grid gap-5">
          <div className="grid gap-1.5">
            <h2 id="empty-h" className="h3">
              {t("deals.empty.title")}
            </h2>
            <p className="m-0 text-ink-3">{t("deals.empty.text")}</p>
          </div>
          <ModeChoice hrefFor={(m) => `/deals/new?mode=${m}`} />
          <div className="card card-soft card-s flex flex-wrap items-center justify-between gap-3">
            <span className="inline-flex items-center gap-3 font-semibold">
              <span className="ico-tile ico-tile-s" aria-hidden="true">
                <Icon name="sparkle" size={18} />
              </span>
              {t("deals.empty.demo")}
            </span>
            <div className="btn-row">{demoButtons}</div>
          </div>
        </section>
      )}

      {visible && sorted && sorted.length > 0 && (
        <>
          {/* one place for «what is next across deals»: the summary. The list itself is sorted by the next deadline,
              so a separate «Ближайшие сроки» strip only repeated its first cards */}
          <DealsSummary deals={sorted} />
          {/* minmax(0,1fr): a long chip row (UZ / EN labels) scrolls inside its own box instead of widening the cards */}
          <section aria-labelledby="all-h" className="grid grid-cols-[minmax(0,1fr)] gap-3">
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
              {/* the heading names what is listed: «Сверка 2» under the «Сверка» chip, not «Все сделки 3» */}
              <h2 id="all-h" className="h4" aria-live="polite">
                {active === "all" ? t("deals.all") : t(`mode.${active}`)} <span className="text-ink-3 tabular-nums">{counts[active]}</span>
              </h2>
              {showFilter && (
                <ChipGroup label={t("deals.filter.label")} scroll>
                  {(["all", "check", "roadmap"] as const).map((f) => (
                    <Chip key={f} selected={active === f} count={counts[f]} onClick={() => setFilter(f)}>
                      {f === "all" ? t("deals.filter.all") : t(`mode.${f}`)}
                    </Chip>
                  ))}
                </ChipGroup>
              )}
            </div>
            <ul className="m-0 grid list-none gap-3.5 p-0 md:grid-cols-2 xl:grid-cols-3">
              {visible.map((d) => (
                <li key={d.id} className="min-w-0">
                  <DealCard deal={d} />
                </li>
              ))}
            </ul>
          </section>
          <div className="mt-8 flex flex-wrap items-center gap-x-3 gap-y-2.5">
            <span className="text-sm font-semibold text-ink-3">{t("deals.tryDemo")}</span>
            <div className="btn-row">{demoButtons}</div>
          </div>
        </>
      )}
    </div>
  );
}

/**
 * Calm summary row above «Ближайшие сроки»: three figures computed from the deal list itself.
 * A figure is shown only when its data exists — no checks yet → words instead of a zero.
 */
function DealsSummary({ deals }: { deals: DealSummary[] }) {
  const t = useT();
  const today = tashkentToday();
  // a deal is in progress until every task of its plan is done (a deal without a plan has not started)
  const active = deals.filter((d) => d.progress.total === 0 || d.progress.done < d.progress.total).length;
  const checked = deals.filter((d) => d.lastRunAt).length;
  const open = deals.reduce((n, d) => n + d.openFindings, 0);
  const withOpen = deals.filter((d) => d.openFindings > 0).length;
  // late work first: the oldest overdue task across deals; otherwise each deal's next open task —
  // the nearest hard one (LC / law) wins, else the nearest of any kind
  const late = deals
    .map((d) => ({ d, o: overdueOf(d, today) }))
    .filter((x) => x.o)
    .sort((a, b) => (a.o!.date < b.o!.date ? -1 : a.o!.date > b.o!.date ? 1 : 0))[0];
  const next = deals.filter((d) => d.nextDeadline).sort((a, b) => (a.nextDeadline!.date < b.nextDeadline!.date ? -1 : a.nextDeadline!.date > b.nextDeadline!.date ? 1 : 0));
  const hard = late ? null : next.find((d) => d.nextDeadline!.hard) ?? null;
  const pick = late?.d ?? hard ?? next[0] ?? null;
  const dl = late?.o ?? pick?.nextDeadline ?? null;
  const n = dl ? daysBetween(today, dl.date) : NaN;
  const tone = Number.isNaN(n) ? null : countdownTone(n);
  const toneCls = tone === "overdue" || tone === "bad" ? "text-red-ink" : tone === "warn" ? "text-amber-ink" : "text-ink";

  return (
    <section aria-label={t("deals.sum.label")} className="deals-sum card card-s mb-8">
      <div className="deals-sum-cell">
        <span className="deals-sum-label">{t("deals.sum.active")}</span>
        <span className="deals-sum-num num">{active}</span>
        <span className="deals-sum-sub">{active === deals.length ? t("deals.sum.allActive") : t("deals.sum.total", { n: deals.length - active })}</span>
      </div>
      <div className="deals-sum-cell">
        <span className="deals-sum-label">{t("deals.sum.open")}</span>
        {checked > 0 ? (
          <>
            <span className={cx("deals-sum-num num", open > 0 ? "text-red-ink" : "text-mint-ink")}>{open}</span>
            <span className="deals-sum-sub">{open > 0 ? t("deals.sum.openIn", { n: withOpen }) : t("deals.noFindings")}</span>
          </>
        ) : (
          <span className="deals-sum-empty">{t("deals.sum.noChecks")}</span>
        )}
      </div>
      {pick && dl ? (
        <Link href={`/deals/${pick.id}`} className="deals-sum-cell deals-sum-link">
          <span className="deals-sum-label">
            {hard ? (
              <span className="hard-dot" aria-hidden="true">
                <Icon name="alert" size={12} stroke={2.6} />
              </span>
            ) : null}
            {hard ? t("deals.sum.hard") : t("deals.nextDeadline")}
          </span>
          <span className={cx("deals-sum-num num", toneCls)}>
            {n < 0 ? (
              t("common.overdue", { n: -n })
            ) : n === 0 ? (
              t("common.today")
            ) : n === 1 ? (
              t("common.tomorrow")
            ) : (
              <>
                {n}
                <small className="deals-sum-unit">{t("deals.sum.unit")}</small>
              </>
            )}
          </span>
          <span className="deals-sum-sub">
            <b className="font-semibold text-ink-2 tabular-nums">{fmtDate(dl.date)}</b> · <span title={dl.title}>{dl.title}</span>
          </span>
          <Icon name="arrow-right" size={18} className="deals-sum-go" />
        </Link>
      ) : (
        <div className="deals-sum-cell">
          <span className="deals-sum-label">{t("deals.nextDeadline")}</span>
          <span className="deals-sum-empty">{t("deals.noDeadline")}</span>
        </div>
      )}
    </section>
  );
}

/** LC number shown above the title only when the title does not already contain it. */
function lcLine(deal: DealSummary): string | null {
  if (!deal.lcNumber) return null;
  if (deal.title.toLowerCase().includes(deal.lcNumber.toLowerCase())) return null;
  return /^lc\b/i.test(deal.lcNumber) ? deal.lcNumber : `LC ${deal.lcNumber}`;
}

function DealCard({ deal }: { deal: DealSummary }) {
  const t = useT();
  const { nextDeadline, progress } = deal;
  // a deadline tool must not hide late work behind the next upcoming date: the oldest overdue task leads the plate
  const late = overdueOf(deal);
  const lc = lcLine(deal);
  // what tells two similar deals apart: the bank, the planned shipment and the day the deal was created
  const meta = [
    deal.bankName,
    deal.plannedShipmentDate ? t("deals.shipment", { d: fmtDate(deal.plannedShipmentDate) }) : null,
    t("deals.created", { d: fmtDate(deal.createdAt.slice(0, 10)) }),
  ].filter(Boolean).join(" · ");
  // checking is part of a roadmap deal only once shipping documents are added (the LC alone is not a set to check);
  // documentsCount already counts shipping documents only
  const showCheck = deal.mode === "check" || !!deal.lastRunAt || deal.documentsCount > 0;
  return (
    <Link href={`/deals/${deal.id}`} className="card card-s card-link deal-card">
      <div className="flex min-w-0 items-center gap-2">
        <Badge tone={deal.mode === "check" ? "info" : "lime"}>{t(`mode.${deal.mode}`)}</Badge>
        {lc ? (
          <span className="truncate text-sm font-semibold text-ink-3 tabular-nums">{noBreakRefs(lc)}</span>
        ) : !deal.lcNumber ? (
          <span className="truncate text-sm text-ink-3">{t("deals.noLc")}</span>
        ) : null}
      </div>
      <div className="grid gap-1">
        <h3 className="deal-title">{noBreakRefs(deal.title)}</h3>
        <span className="truncate text-sm text-ink-3 tabular-nums">{meta}</span>
      </div>

      {!deal.lcNumber && !nextDeadline && !late ? (
        // no LC yet: one action line instead of an empty «no deadlines» plate (the whole card opens the deal)
        <span className="deal-nolc">
          <Icon name="upload" size={18} />
          {t("deals.uploadLc")}
          <Icon name="arrow-right" size={16} className="ml-auto" />
        </span>
      ) : (
      <div className={cx("deal-next", !nextDeadline && !late && "is-empty")}>
        {late ? (
          <>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-[0.06em] text-red-ink tabular-nums">{t("deals.overdue", { n: late.count })}</span>
              <Countdown date={late.date} />
            </div>
            <span className="line-clamp-2 font-semibold leading-snug">{late.title}</span>
            <span className="text-sm text-ink-3 tabular-nums">{fmtDate(late.date)}</span>
          </>
        ) : nextDeadline ? (
          <>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-[0.06em] text-ink-3">{t("deals.nextDeadline")}</span>
              <Countdown date={nextDeadline.date} />
            </div>
            <span className="line-clamp-2 font-semibold leading-snug">{nextDeadline.title}</span>
            <span className="text-sm text-ink-3 tabular-nums">{fmtDate(nextDeadline.date)}</span>
          </>
        ) : (
          <span className="inline-flex items-center gap-2 text-sm text-ink-3">
            <Icon name="calendar" size={16} />
            {t("deals.noDeadline")}
          </span>
        )}
      </div>
      )}

      {/* fixed two-row footer: status pills, then the task progress across the full width */}
      <div className="deal-foot">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {deal.openFindings > 0 ? (
            <Badge tone="bad">{t("deals.openFindings", { n: deal.openFindings })}</Badge>
          ) : deal.lastRunAt ? (
            <Badge tone="ok">{t("deals.noFindings")}</Badge>
          ) : showCheck ? (
            <Badge>{t("deals.notChecked")}</Badge>
          ) : null}
          <span className="inline-flex items-center gap-1 text-sm font-semibold text-ink-3 tabular-nums">
            <Icon name="file" size={16} />
            {t("deals.docsShort", { n: deal.documentsCount })}
          </span>
        </div>
        {progress.total > 0 ? (
          <div className="flex items-center gap-3 text-sm font-semibold text-ink-3 tabular-nums">
            <span className="shrink-0">{t("deals.tasksDone", { a: progress.done, b: progress.total })}</span>
            <ProgressBar value={progress.done} max={progress.total} label={t("deals.tasks")} className="flex-1" />
          </div>
        ) : null}
      </div>
    </Link>
  );
}

/** Loading state in the shape of the page: the summary row + deal cards (shared with the route skeleton). */
function DealsSkeleton({ label }: { label: string }) {
  return (
    <div aria-busy="true" aria-label={label}>
      <DealsListSkeleton />
    </div>
  );
}
