/** Date/time helpers for shell pages (Asia/Tashkent). */
import { tashkentToday, daysBetween } from "@/components/ui/utils";

/** ISO datetime → { day: "YYYY-MM-DD", time: "HH:MM" } in Asia/Tashkent. */
export function tashkentParts(iso: string): { day: string; time: string } {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { day: iso.slice(0, 10), time: "" };
  const day = tashkentToday(d);
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Tashkent", hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
  return { day, time };
}

/** "today" | "yesterday" | "older" relative to today in Tashkent. */
export function dayBucket(day: string, today: string = tashkentToday()): "today" | "yesterday" | "older" {
  const n = daysBetween(day, today);
  if (n <= 0) return "today";
  if (n === 1) return "yesterday";
  return "older";
}

/** The oldest overdue open task of a deal (DealSummary.oldestOverdue, from the server) and how many are overdue. */
export interface OverdueInfo {
  overdueCount?: number;
  oldestOverdue?: { title: string; date: string } | null;
}

/** What deadline ordering needs from a deal summary. */
export interface DeadlineSortable extends Pick<OverdueInfo, "oldestOverdue"> {
  nextDeadline: { date: string; hard: boolean } | null;
  createdAt: string;
}

/** The date a deal is ranked by: its oldest overdue task if any (that work is already late), else its next deadline. */
function leadDate(d: DeadlineSortable): { date: string; hard: boolean } | null {
  if (d.oldestOverdue) return { date: d.oldestOverdue.date, hard: false };
  return d.nextDeadline;
}

/**
 * Deal cards order: overdue / closest next deadline first; deals without a deadline last (newest first).
 * Same date → hard deadline first. Pure, does not mutate.
 */
export function sortDealsByDeadline<T extends DeadlineSortable>(deals: T[]): T[] {
  return [...deals].sort((a, b) => {
    const da = leadDate(a);
    const db = leadDate(b);
    if (da && db) {
      if (da.date !== db.date) return da.date < db.date ? -1 : 1;
      if (da.hard !== db.hard) return da.hard ? -1 : 1;
      return a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0;
    }
    if (da) return -1;
    if (db) return 1;
    return a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0;
  });
}

/**
 * What a deal card shows about late work: the oldest overdue task and the count. Reads the server's
 * oldestOverdue / overdueCount; a next deadline that is already past (the server's fallback when nothing is upcoming) counts too.
 */
export function overdueOf(d: OverdueInfo & { nextDeadline: { title: string; date: string } | null }, today: string = tashkentToday()): { title: string; date: string; count: number } | null {
  if (d.oldestOverdue) return { title: d.oldestOverdue.title, date: d.oldestOverdue.date, count: Math.max(1, d.overdueCount ?? 1) };
  if (d.nextDeadline && d.nextDeadline.date < today) return { title: d.nextDeadline.title, date: d.nextDeadline.date, count: Math.max(1, d.overdueCount ?? 1) };
  return null;
}

/** `/deals?mode=check|roadmap` → the deal-list filter; anything else is «Все». */
export function dealFilterFromQuery(v: string | null | undefined): "all" | "check" | "roadmap" {
  return v === "check" || v === "roadmap" ? v : "all";
}

/**
 * «Ближайшие сроки» strip: up to `limit` deals that have a next deadline —
 * overdue first, then hard (LC / law) deadlines, then soft ones; by date inside each group.
 */
export function upcomingDeadlines<T extends DeadlineSortable>(deals: T[], today: string = tashkentToday(), limit = 5): T[] {
  const rank = (d: T) => (d.nextDeadline!.date < today ? 0 : d.nextDeadline!.hard ? 1 : 2);
  return deals
    .filter((d) => d.nextDeadline)
    .sort((a, b) => rank(a) - rank(b) || (a.nextDeadline!.date < b.nextDeadline!.date ? -1 : a.nextDeadline!.date > b.nextDeadline!.date ? 1 : 0))
    .slice(0, limit);
}

export interface DeadlineNotice {
  /** Task name from the quotes in the body: «Получить накладную CMR». */
  task: string;
  /** Due date, YYYY-MM-DD. */
  date: string;
  /** Deal reference after « · » in the title (LC number or deal title), if any. */
  ref: string | null;
  /** «Подготовьте: …» sentence, if any. */
  prep: string | null;
  /**
   * Per-deal overdue summary (kind 'overdue' without a task): how many tasks it covers, from «Просрочено: N · …».
   * `task` and `date` are then the oldest of them. null for a reminder about one task.
   */
  count: number | null;
}

/**
 * Reads a deadline reminder written by the scheduler (ru / uz / en) into parts, so the row can lead with the task
 * instead of repeating «Осталось 10 дней» in the title and the body. Returns null when the text has another shape.
 */
export function parseDeadlineNotice(n: { kind: string; title: string; body: string; taskId?: string | null }): DeadlineNotice | null {
  if (n.kind !== "deadline" && n.kind !== "overdue") return null;
  const task = /«([^»]+)»|“([^”]+)”/.exec(n.body);
  const d = /\b(\d{2})\.(\d{2})\.(\d{4})\b/.exec(n.body);
  if (!task || !d) return null;
  const sep = n.title.indexOf(" · ");
  const prep = /(?:Подготовьте|Tayyorlang|Prepare):\s*([^]+?)\.?\s*$/.exec(n.body);
  const many = n.kind === "overdue" && n.taskId === null ? /:\s*(\d+)\s·/.exec(n.title) : null;
  return {
    task: (task[1] ?? task[2]).trim(),
    date: `${d[3]}-${d[2]}-${d[1]}`,
    ref: sep >= 0 ? n.title.slice(sep + 3).trim() || null : null,
    prep: prep ? prep[1].trim() : null,
    count: many ? Number(many[1]) : null,
  };
}

/** What grouping needs from a notification. */
export interface GroupableNotice {
  id: string;
  dealId: string | null;
  taskId: string | null;
  kind: string;
  title: string;
  body: string;
  read: boolean;
  createdAt: string;
}

/** One line of a deal group: the latest notice of a task (older reminders of the same task are folded into it). */
export interface NoticeEntry<N extends GroupableNotice> {
  n: N;
  /** Ids of every notice folded into this line (marking the line read marks them all). */
  ids: string[];
  unread: boolean;
  /** Due date of a deadline reminder, YYYY-MM-DD, else null. */
  due: string | null;
}

export interface NoticeGroup<N extends GroupableNotice> {
  /** Deal id; null = notices that belong to no deal. */
  dealId: string | null;
  entries: Array<NoticeEntry<N>>;
  overdue: number;
  today: number;
  unread: number;
  /** Newest createdAt in the group. */
  latest: string;
}

/**
 * Notification center: one group per deal instead of one long day list.
 * Inside a deal, reminders of the same task fold into its latest one; deadline lines go by due date
 * (the most overdue first), other news after them, newest first. Groups with unread news come first,
 * then the most recently active; notices without a deal go last. Pure, does not mutate.
 */
export function groupNoticesByDeal<N extends GroupableNotice>(items: N[], today: string = tashkentToday()): Array<NoticeGroup<N>> {
  const groups = new Map<string, { dealId: string | null; byKey: Map<string, NoticeEntry<N>> }>();
  for (const n of items) {
    const gk = n.dealId ?? "";
    if (!groups.has(gk)) groups.set(gk, { dealId: n.dealId, byKey: new Map() });
    const g = groups.get(gk)!;
    const ek = n.taskId ? `t:${n.taskId}` : `n:${n.id}`;
    const prev = g.byKey.get(ek);
    if (!prev) {
      g.byKey.set(ek, { n, ids: [n.id], unread: !n.read, due: parseDeadlineNotice(n)?.date ?? null });
    } else {
      const newer = n.createdAt > prev.n.createdAt;
      g.byKey.set(ek, {
        n: newer ? n : prev.n,
        ids: [...prev.ids, n.id],
        unread: prev.unread || !n.read,
        due: newer ? (parseDeadlineNotice(n)?.date ?? null) : prev.due,
      });
    }
  }
  const out: Array<NoticeGroup<N>> = [];
  for (const { dealId, byKey } of groups.values()) {
    const entries = [...byKey.values()].sort((a, b) => {
      if (a.due && b.due) return a.due < b.due ? -1 : a.due > b.due ? 1 : 0;
      if (a.due) return -1;
      if (b.due) return 1;
      return a.n.createdAt < b.n.createdAt ? 1 : a.n.createdAt > b.n.createdAt ? -1 : 0;
    });
    let overdue = 0;
    let dueToday = 0;
    let unread = 0;
    let latest = "";
    for (const e of entries) {
      if (e.due && e.due < today) overdue++;
      else if (e.due === today) dueToday++;
      if (e.unread) unread++;
      if (e.n.createdAt > latest) latest = e.n.createdAt;
    }
    out.push({ dealId, entries, overdue, today: dueToday, unread, latest });
  }
  return out.sort((a, b) => {
    if (!a.dealId !== !b.dealId) return a.dealId ? -1 : 1;
    if (!a.unread !== !b.unread) return a.unread ? -1 : 1;
    return a.latest < b.latest ? 1 : a.latest > b.latest ? -1 : 0;
  });
}
