"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api-client";
import { fmtDate, useT } from "@/lib/i18n";
import type { AppNotification, DealSummary } from "@/lib/types";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { Chip, ChipGroup } from "@/components/ui/Chip";
import { Skeleton, Spinner } from "@/components/ui/Spinner";
import { Icon, type IconName } from "@/components/ui/Icon";
import { useToast } from "@/components/ui/Toast";
import { cx, noBreakRefs, tashkentToday } from "@/components/ui/utils";
import { Countdown } from "@/components/ui/Countdown";
import { RequireAuth } from "@/components/shell/RequireAuth";
import { notificationHref, useNotifications } from "@/components/shell/NotificationsProvider";
import { groupNoticesByDeal, parseDeadlineNotice, tashkentParts, type NoticeEntry, type NoticeGroup } from "@/components/shell/format";

/** Filter chips → notification kinds («system» shows only under «Все»). */
type Filter = "all" | "deadlines" | "checks" | "docs";
const FILTER_KINDS: Record<Exclude<Filter, "all">, AppNotification["kind"][]> = {
  deadlines: ["deadline", "overdue"],
  checks: ["check_done"],
  docs: ["document_ready"],
};
const FILTERS: Filter[] = ["all", "deadlines", "checks", "docs"];
/** Lines shown per open deal before «Показать ещё». */
const ROWS = 6;
/** Deal groups shown before «Ещё сделки». */
const GROUPS = 8;

function matches(n: AppNotification, f: Filter) {
  return f === "all" || FILTER_KINDS[f].includes(n.kind);
}

export default function NotificationsPage() {
  return (
    <RequireAuth>
      <Notifications />
    </RequireAuth>
  );
}

function Notifications() {
  const t = useT();
  const { items, unread, loaded, markRead, markAllRead, checkNow } = useNotifications();
  const { success, error } = useToast();
  const [checking, setChecking] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [deals, setDeals] = useState<Map<string, DealSummary>>(new Map());
  // which deal groups are open (by key); null = the default (only the first group open)
  const [open, setOpen] = useState<Set<string> | null>(null);
  const [groupLimit, setGroupLimit] = useState(GROUPS);

  // deal names for the group headers («LC-2026-001 · Berlin Fashion GmbH · создана 18.12.2026»)
  useEffect(() => {
    let alive = true;
    api<{ deals: DealSummary[] }>("/api/deals").then(
      (r) => alive && setDeals(new Map((r.deals ?? []).map((d) => [d.id, d]))),
      () => {
        /* headers fall back to the LC reference in the notice */
      },
    );
    return () => {
      alive = false;
    };
  }, []);

  const counts = useMemo(() => {
    const c = { all: items.length, deadlines: 0, checks: 0, docs: 0 } as Record<Filter, number>;
    for (const n of items) for (const f of FILTERS) if (f !== "all" && matches(n, f)) c[f]++;
    return c;
  }, [items]);
  // a chip with nothing behind it is not shown; the row is hidden when no chip would narrow the list
  const visibleFilters = FILTERS.filter((f) => f === "all" || counts[f] > 0);
  const active: Filter = counts[filter] > 0 ? filter : "all";

  const groups = useMemo(() => groupNoticesByDeal(items.filter((n) => matches(n, active)), tashkentToday()), [items, active]);
  const keyOf = (g: NoticeGroup<AppNotification>) => g.dealId ?? "general";
  const isOpen = (g: NoticeGroup<AppNotification>, i: number) => groups.length === 1 || (open ? open.has(keyOf(g)) : i === 0);
  const toggle = (g: NoticeGroup<AppNotification>, i: number) => {
    const next = new Set(open ?? (groups[0] ? [keyOf(groups[0])] : []));
    const k = keyOf(g);
    if (isOpen(g, i)) next.delete(k);
    else next.add(k);
    setOpen(next);
  };

  const runCheck = async () => {
    setChecking(true);
    try {
      const n = await checkNow();
      success(n > 0 ? t("notifs.created", { n }) : t("notifs.noneCreated"));
    } catch (e) {
      error(t("common.error"), e instanceof Error ? e.message : undefined);
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="page-narrow pb-12">
      <PageHeader
        title={t("notifs.title")}
        actions={
          unread > 0 ? (
            <Button variant="ghost" size="s" icon="check" onClick={() => void markAllRead()}>
              {t("notifs.readAll")}
            </Button>
          ) : undefined
        }
      />

      {!loaded ? (
        <div className="grid gap-4" aria-busy="true" aria-label={t("common.loading")}>
          <div className="flex gap-2">
            <Skeleton w={84} h={40} round />
            <Skeleton w={96} h={40} round />
            <Skeleton w={120} h={40} round />
          </div>
          {[0, 1, 2].map((i) => (
            <div key={i} className="notif-group">
              <div className="notif-group-head">
                <div className="grid min-w-0 flex-1 gap-2">
                  <Skeleton w="min(340px, 70%)" h={20} />
                  <Skeleton w="min(240px, 50%)" h={14} />
                </div>
              </div>
              {i === 0 && (
                <div className="notif-list">
                  {[0, 1, 2].map((j) => (
                    <div key={j} className="notif-row">
                      <div className="notif-main">
                        <Skeleton w={40} h={40} className="notif-ico" />
                        <div className="grid min-w-0 flex-1 gap-2">
                          <Skeleton w="50%" h={18} />
                          <Skeleton w="30%" h={28} round />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="card">
          <EmptyState
            sticker="calendar"
            title={t("notifs.empty.title")}
            text={t("notifs.empty.text")}
            action={
              <Button href="/settings" variant="white" icon="settings">
                {t("notifs.settings")}
              </Button>
            }
          />
        </div>
      ) : (
        <div className="grid gap-4">
          {visibleFilters.some((f) => f !== "all" && counts[f] < counts.all) && (
            <ChipGroup label={t("notifs.filter.label")} scroll className="mb-2">
              {visibleFilters.map((f) => (
                <Chip key={f} selected={active === f} count={counts[f]} onClick={() => setFilter(f)}>
                  {t(`notifs.filter.${f}`)}
                </Chip>
              ))}
            </ChipGroup>
          )}
          {groups.slice(0, groupLimit).map((g, i) => (
            <DealGroup
              key={keyOf(g)}
              group={g}
              deal={g.dealId ? deals.get(g.dealId) ?? null : null}
              open={isOpen(g, i)}
              collapsible={groups.length > 1}
              onToggle={() => toggle(g, i)}
              onRead={(ids) => void markRead(ids)}
            />
          ))}
          {groups.length > groupLimit && (
            <button type="button" className="notif-more justify-self-center" onClick={() => setGroupLimit((n) => n + GROUPS)}>
              {t("notifs.moreDeals", { n: groups.length - groupLimit })}
              <Icon name="chevron-down" size={16} />
            </button>
          )}
          {/* housekeeping at the end of the list: quiet, side by side */}
          <div className="mt-4 flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
            <button
              type="button"
              className="inline-flex min-h-10 items-center gap-2 rounded-full px-3 text-sm font-semibold text-ink-3 hover:text-ink disabled:opacity-60"
              onClick={() => void runCheck()}
              disabled={checking}
              aria-busy={checking || undefined}
            >
              {checking ? <Spinner size={16} /> : <Icon name="refresh" size={16} />}
              {t("notifs.checkNow")}
            </button>
            <Link href="/settings" className="inline-flex min-h-10 items-center gap-2 rounded-full px-3 text-sm font-semibold text-ink-3 hover:text-ink">
              <Icon name="settings" size={16} />
              {t("notifs.settings")}
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * One deal: a header that says which deal it is and what is urgent («просрочено: 9 · сегодня: 2 · новых: 3»),
 * expandable to its lines. The deal is told apart by its title, bank and creation date (every demo shares the LC number).
 */
function DealGroup({
  group, deal, open, collapsible, onToggle, onRead,
}: {
  group: NoticeGroup<AppNotification>;
  deal: DealSummary | null;
  open: boolean;
  collapsible: boolean;
  onToggle: () => void;
  onRead: (ids: string[]) => void;
}) {
  const t = useT();
  const [limit, setLimit] = useState(ROWS);
  const first = group.entries[0]?.n;
  const ref = first ? parseDeadlineNotice(first)?.ref ?? null : null;
  const title = group.dealId ? deal?.title ?? ref ?? t("notifs.deal.fallback") : t("notifs.group.general");
  const meta = deal ? [t(`mode.${deal.mode}`), deal.bankName, t("deals.created", { d: fmtDate(deal.createdAt.slice(0, 10)) })].filter(Boolean).join(" · ") : null;
  const bodyId = `ng-${group.dealId ?? "general"}`;
  const shown = group.entries.slice(0, limit);

  const head = (
    <>
      <span className="grid min-w-0 flex-1 gap-1">
        <span className="notif-group-title">{noBreakRefs(title)}</span>
        {meta ? <span className="text-sm leading-snug text-ink-3 tabular-nums">{meta}</span> : null}
        <span className="notif-group-sum">
          {group.overdue > 0 && <span className="text-red-ink">{t("notifs.g.overdue", { n: group.overdue })}</span>}
          {group.today > 0 && <span className="text-red-ink">{t("notifs.g.today", { n: group.today })}</span>}
          {group.unread > 0 && (
            <span className="inline-flex items-center text-ink">
              <span className="notif-dot" aria-hidden="true" />
              {t("notifs.g.new", { n: group.unread })}
            </span>
          )}
          {group.overdue + group.today + group.unread === 0 && <span>{t("notifs.g.total", { n: group.entries.length })}</span>}
        </span>
      </span>
      {collapsible ? <Icon name="chevron-down" size={20} className={cx("notif-group-chev", open && "is-open")} /> : null}
    </>
  );

  return (
    <section className={cx("notif-group", open && "is-open")} aria-label={title}>
      <div className="notif-group-bar">
        {collapsible ? (
          <button type="button" className="notif-group-head" aria-expanded={open} aria-controls={bodyId} onClick={onToggle}>
            {head}
          </button>
        ) : (
          <div className="notif-group-head">{head}</div>
        )}
        {group.dealId && (
          <Link href={`/deals/${group.dealId}`} className="round-btn notif-group-go" aria-label={t("notifs.openDeal")} title={t("notifs.openDeal")}>
            <Icon name="arrow-right" size={18} />
          </Link>
        )}
      </div>
      {open && (
        <div id={bodyId}>
          <ul className="notif-list">
            {shown.map((e) => (
              <li key={e.n.id}>
                <NotificationRow entry={e} showRef={!group.dealId || !deal} onRead={() => onRead(e.ids)} />
              </li>
            ))}
          </ul>
          {group.entries.length > limit && (
            <div className="notif-group-foot">
              <button type="button" className="notif-more" onClick={() => setLimit((n) => n + ROWS * 2)}>
                {t("notifs.more", { n: group.entries.length - limit })}
                <Icon name="chevron-down" size={16} />
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

const KIND_ICON: Record<AppNotification["kind"], IconName> = {
  deadline: "calendar",
  overdue: "alert",
  check_done: "shield",
  document_ready: "file",
  system: "info",
};

/**
 * One line. A deadline leads with the task («Получить накладную CMR»), then the countdown and the date,
 * then what to prepare. The whole row opens the task; only «Прочитано» is a separate control.
 * Unread: black dot, bold title. Read: regular weight.
 */
function NotificationRow({ entry, showRef, onRead }: { entry: NoticeEntry<AppNotification>; showRef: boolean; onRead: () => void }) {
  const t = useT();
  const { n } = entry;
  const { day, time } = tashkentParts(n.createdAt);
  const when = day === tashkentToday() ? time : fmtDate(day);
  const href = notificationHref(n);
  const dl = parseDeadlineNotice(n);
  const unread = entry.unread;
  const sub = dl ? [showRef && dl.ref ? noBreakRefs(dl.ref) : null, dl.prep ? t("notifs.prep", { list: dl.prep }) : null].filter(Boolean).join(" · ") : "";
  return (
    <article className={cx("notif-row", unread && "is-unread")} aria-label={dl?.task ?? n.title}>
      <Link href={href} className="notif-main" onClick={() => { if (unread) onRead(); }}>
        <span className={cx("notif-ico", `sev-${n.severity}`)} aria-hidden="true">
          <Icon name={KIND_ICON[n.kind]} size={20} />
        </span>
        <span className="grid min-w-0 flex-1 gap-1">
          <span className="flex items-start justify-between gap-3">
            <span className="notif-title">
              {unread && <span className="notif-dot" aria-label={t("notifs.new")} />}
              {dl ? dl.task : noBreakRefs(n.title)}
            </span>
            <span className="shrink-0 pt-0.5 text-xs font-semibold text-ink-3 tabular-nums">{when}</span>
          </span>
          {dl ? (
            <>
              <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                {/* a per-deal summary covers several late tasks: say how many, the title is the oldest of them */}
                {dl.count !== null && dl.count > 1 && <b className="font-semibold text-red-ink tabular-nums">{t("deals.overdue", { n: dl.count })}</b>}
                <Countdown date={dl.date} />
                <b className="font-semibold text-ink-2 tabular-nums">{fmtDate(dl.date)}</b>
              </span>
              {sub && <span className="line-clamp-2 text-[0.92rem] leading-snug text-ink-3">{sub}</span>}
            </>
          ) : (
            <span className="line-clamp-2 text-[0.92rem] leading-snug text-ink-2">{noBreakRefs(n.body)}</span>
          )}
        </span>
        <Icon name="arrow-right" size={18} className="notif-chev" />
      </Link>
      {unread && (
        <button type="button" className="round-btn notif-check" aria-label={t("notifs.markRead")} title={t("notifs.markRead")} onClick={(e) => markAndKeepFocus(e.currentTarget, onRead)}>
          <Icon name="check" size={18} />
        </button>
      )}
    </article>
  );
}

/**
 * «Прочитано» removes its own button, which would drop keyboard focus to <body>. Focus moves on instead: to the next
 * row's ✓ (a run of rows is cleared by pressing Enter again), else the previous one, else this row's link.
 */
function markAndKeepFocus(button: HTMLElement, onRead: () => void) {
  const checks = Array.from(document.querySelectorAll<HTMLElement>(".notif-check"));
  const i = checks.indexOf(button);
  const rowLink = button.closest(".notif-row")?.querySelector<HTMLElement>(".notif-main") ?? null;
  const target = checks[i + 1] ?? checks[i - 1] ?? rowLink;
  // the target is another row's button or this row's link — both stay mounted, so focus can move right away
  target?.focus();
  onRead();
}
