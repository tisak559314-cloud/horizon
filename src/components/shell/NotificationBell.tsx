"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { fmtDate, useT } from "@/lib/i18n";
import { Icon } from "@/components/ui/Icon";
import { SeverityDot } from "@/components/ui/StatusPill";
import { cx, tashkentToday } from "@/components/ui/utils";
import { notificationHref, useNotifications } from "./NotificationsProvider";
import { dayBucket, parseDeadlineNotice, tashkentParts } from "./format";

/** Round bell button with unread counter; dropdown with the latest 8 notifications. */
export function NotificationBell() {
  const t = useT();
  const router = useRouter();
  const { items, unread, markRead, markAllRead } = useNotifications();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        btnRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const latest = items.slice(0, 8);
  const todayIso = tashkentToday();
  const label = unread > 0 ? `${t("bell.title")}: ${t("bell.unread", { n: unread })}` : t("bell.title");

  return (
    <div className="dropdown" ref={ref}>
      <button ref={btnRef} type="button" className="round-btn" aria-label={label} aria-haspopup="dialog" aria-expanded={open} aria-controls={menuId} onClick={() => setOpen((o) => !o)}>
        <Icon name="bell" size={20} />
        {unread > 0 && <span className="count-dot" aria-hidden="true">{unread > 99 ? "99+" : unread}</span>}
      </button>
      {open && (
        <div id={menuId} role="dialog" aria-label={t("bell.title")} className="dropdown-menu notif-menu">
          <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
            <b className="font-display text-[0.95rem] tracking-tight">{t("bell.title")}</b>
            {unread > 0 && (
              <button type="button" className="min-h-10 rounded-full px-3 text-sm font-semibold text-blue hover:bg-bg-2" onClick={() => void markAllRead()}>
                {t("bell.readAll")}
              </button>
            )}
          </div>
          {latest.length === 0 ? (
            <p className="m-0 px-4 py-8 text-center text-ink-3">{t("bell.empty")}</p>
          ) : (
            <ul className="m-0 max-h-[min(60vh,460px)] list-none overflow-y-auto p-0">
              {latest.map((n) => {
                const { day, time } = tashkentParts(n.createdAt);
                const b = dayBucket(day);
                const when = b === "today" ? time : b === "yesterday" ? `${t("common.yesterday")}, ${time}` : fmtDate(day);
                const dl = parseDeadlineNotice(n);
                return (
                  <li key={n.id}>
                    <button
                      type="button"
                      className={cx("notif-item", !n.read && "is-unread")}
                      onClick={() => {
                        if (!n.read) void markRead([n.id]);
                        setOpen(false);
                        router.push(notificationHref(n));
                      }}
                    >
                      <SeverityDot severity={n.severity} className="mt-1.5" />
                      <span className="grid min-w-0 flex-1 gap-0.5">
                        <span className={cx("text-[0.92rem] leading-snug", n.read ? "font-semibold text-ink-2" : "font-extrabold")}>{dl ? dl.task : n.title}</span>
                        <span className="line-clamp-2 text-sm text-ink-3">
                          {dl
                            ? [dl.count !== null && dl.count > 1 ? t("deals.overdue", { n: dl.count }) : null, t(dl.date < todayIso ? "bell.overdueOn" : "bell.dueOn", { d: fmtDate(dl.date) }), dl.ref].filter(Boolean).join(" · ")
                            : n.body}
                        </span>
                      </span>
                      <span className="shrink-0 text-xs font-semibold text-ink-3 tabular-nums">{when}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <Link href="/notifications" onClick={() => setOpen(false)} className="flex min-h-12 items-center justify-between px-4 font-bold hover:bg-bg-2">
            {t("bell.all")}
            <Icon name="arrow-right" size={18} />
          </Link>
        </div>
      )}
    </div>
  );
}
