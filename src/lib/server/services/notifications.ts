import { diffDays, isValidIso } from "@/lib/engine";
import type { AppNotification, Deal, DocType, Lang, RoadmapTask, User } from "@/lib/types";
import { listDeals } from "../repos/deals";
import { addReminderMarks, hasDedupe, hasReminderMark, insertNotification } from "../repos/notifications";
import { listTasks } from "../repos/tasks";
import { getSettings, getUser, listUsers } from "../repos/users";
import { fmtDate, today } from "../util";
import { lcState, presentDocTypes } from "./context";
import { notificationPushPayload, sendPushToUser } from "./push";
import { sendTelegram } from "./telegram";
import { daysLeftPhrase, docName } from "./texts";

/** Persist an in-app notification and fan out to push / Telegram per user settings. Deduped by (user, dedupeKey). */
export async function notify(n: Omit<AppNotification, "id" | "createdAt" | "read">): Promise<AppNotification | null> {
  const created = insertNotification(n);
  if (!created) return null;
  await dispatch(created);
  return created;
}

async function dispatch(n: AppNotification): Promise<void> {
  try {
    const s = getSettings(n.userId);
    const jobs: Promise<unknown>[] = [];
    if (s.channels.push) jobs.push(sendPushToUser(n.userId, notificationPushPayload(n)));
    if (s.channels.telegram && s.telegramChatId) jobs.push(sendTelegram(s.telegramChatId, `${n.title}\n${n.body}`));
    await Promise.allSettled(jobs);
  } catch {
    /* delivery is best-effort */
  }
}

const PREP_KINDS: RoadmapTask["kind"][] = ["shipment", "presentation", "expiry", "precheck", "transport_doc", "document_prep", "certificate"];

function missingDocsFor(task: RoadmapTask, missing: DocType[]): DocType[] {
  if (task.docType) return missing.includes(task.docType) ? [task.docType] : [];
  if (PREP_KINDS.includes(task.kind)) return missing;
  return [];
}

export function deadlineBody(task: RoadmapTask, daysLeft: number, missing: DocType[], lang: Lang): string {
  const date = fmtDate(task.dueDate);
  const docs = missingDocsFor(task, missing).map((t) => docName(t, lang));
  const prep = prepSentence(docs, lang);
  if (daysLeft < 0) {
    const ago = -daysLeft;
    if (lang === "ru") return `Срок «${task.title}» прошёл ${date} (${ago} дн. назад).${prep}`;
    if (lang === "uz") return `«${task.title}» muddati ${date} da o'tdi (${ago} kun oldin).${prep}`;
    return `“${task.title}” was due on ${date} (${ago} days ago).${prep}`;
  }
  if (daysLeft === 0) {
    if (lang === "ru") return `Сегодня последний день: «${task.title}» (${date}).${prep}`;
    if (lang === "uz") return `Bugun oxirgi kun: «${task.title}» (${date}).${prep}`;
    return `Today is the last day: “${task.title}” (${date}).${prep}`;
  }
  if (lang === "ru") return `${daysLeftPhrase(daysLeft, lang)} до «${task.title}» (${date}).${prep}`;
  if (lang === "uz") return `«${task.title}» gacha ${daysLeftPhrase(daysLeft, lang)} (${date}).${prep}`;
  return `${daysLeftPhrase(daysLeft, lang)} until “${task.title}” (${date}).${prep}`;
}

function deadlineTitle(deal: Deal, task: RoadmapTask, daysLeft: number, lang: Lang): string {
  const label = deal.lcNumber || deal.title;
  if (daysLeft < 0) return lang === "ru" ? `Просрочено · ${label}` : lang === "uz" ? `Muddati o'tdi · ${label}` : `Overdue · ${label}`;
  if (daysLeft === 0) return lang === "ru" ? `Сегодня срок · ${label}` : lang === "uz" ? `Bugun muddat · ${label}` : `Due today · ${label}`;
  return `${daysLeftPhrase(daysLeft, lang)} · ${label}`;
}

function severityFor(task: RoadmapTask, daysLeft: number): AppNotification["severity"] {
  if (daysLeft < 0 || daysLeft <= 3 || (task.hard && daysLeft <= 7)) return "critical";
  if (daysLeft <= 10) return "warning";
  return "info";
}

/** Required document types (from effective LC terms) that are not uploaded yet. */
function missingRequired(dealId: string): DocType[] {
  const { terms } = lcState(dealId);
  if (!terms) return [];
  const present = new Set(presentDocTypes(dealId));
  const req = [...new Set((terms.requiredDocuments ?? []).map((r) => r.docType))];
  return req.filter((t) => t !== "LC" && t !== "LC_AMENDMENT" && !present.has(t));
}

function ruTasks(n: number): string {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return "задач";
  if (b === 1) return "задача";
  if (b >= 2 && b <= 4) return "задачи";
  return "задач";
}

function prepSentence(docs: string[], lang: Lang): string {
  if (!docs.length) return "";
  return lang === "ru" ? ` Подготовьте: ${docs.join(", ")}.` : lang === "uz" ? ` Tayyorlang: ${docs.join(", ")}.` : ` Prepare: ${docs.join(", ")}.`;
}

/** One reminder for several tasks that became overdue at once: the count, then the oldest one. */
export function overdueSummaryBody(items: Array<{ task: RoadmapTask; daysLeft: number }>, missing: DocType[], lang: Lang): string {
  const n = items.length;
  const { task, daysLeft } = items[0];
  const date = fmtDate(task.dueDate);
  const ago = -daysLeft;
  const docs = [...new Set(items.flatMap((i) => missingDocsFor(i.task, missing)))].map((t) => docName(t, lang));
  const prep = prepSentence(docs, lang);
  if (lang === "ru") return `Просрочено ${n} ${ruTasks(n)}. Самая давняя — «${task.title}», срок ${date} (${ago} дн. назад).${prep}`;
  if (lang === "uz") return `${n} ta vazifa muddati o'tdi. Eng eskisi — «${task.title}», muddati ${date} (${ago} kun oldin).${prep}`;
  return `${n} tasks are overdue. The oldest is “${task.title}”, due ${date} (${ago} days ago).${prep}`;
}

function overdueSummaryTitle(deal: Deal, n: number, lang: Lang): string {
  const label = deal.lcNumber || deal.title;
  if (lang === "ru") return `Просрочено: ${n} · ${label}`;
  if (lang === "uz") return `Muddati o'tdi: ${n} · ${label}`;
  return `Overdue: ${n} · ${label}`;
}

const overdueKey = (taskId: string) => `task:${taskId}:overdue`;

/** Reminders of one deal for one user. Returns the number of notifications created. */
async function tickDeal(user: User, deal: Deal, thresholds: number[], lang: Lang, t0: string): Promise<number> {
  // A stored date that is not a real calendar date is skipped (never thrown on): one bad row must not stop reminders.
  const tasks = listTasks(deal.id).filter((t) => t.status !== "done" && isValidIso(t.dueDate));
  if (!tasks.length) return 0;
  const missing = missingRequired(deal.id);
  let created = 0;
  const overdue: Array<{ task: RoadmapTask; daysLeft: number }> = [];
  for (const task of tasks) {
    const daysLeft = diffDays(t0, task.dueDate!);
    if (daysLeft < 0) {
      const key = overdueKey(task.id);
      if (!hasDedupe(user.id, key) && !hasReminderMark(user.id, key)) overdue.push({ task, daysLeft });
      continue;
    }
    const th = thresholds.find((x) => x >= daysLeft);
    if (th === undefined) continue;
    const n = await notify({
      userId: user.id,
      dealId: deal.id,
      taskId: task.id,
      kind: "deadline",
      title: deadlineTitle(deal, task, daysLeft, lang),
      body: deadlineBody(task, daysLeft, missing, lang),
      daysLeft,
      severity: severityFor(task, daysLeft),
      dedupeKey: `task:${task.id}:${th}`,
      url: `/deals/${deal.id}`,
    });
    if (n) created++;
  }
  if (overdue.length === 1) {
    const { task, daysLeft } = overdue[0];
    const n = await notify({
      userId: user.id,
      dealId: deal.id,
      taskId: task.id,
      kind: "overdue",
      title: deadlineTitle(deal, task, daysLeft, lang),
      body: deadlineBody(task, daysLeft, missing, lang),
      daysLeft,
      severity: severityFor(task, daysLeft),
      dedupeKey: overdueKey(task.id),
      url: `/deals/${deal.id}`,
    });
    if (n) created++;
  } else if (overdue.length > 1) {
    // Several tasks overdue at once (e.g. a deal created after its LC dates): one summary, not a flood.
    // The tasks it covers are marked, so they never get an overdue notice of their own later.
    overdue.sort((a, b) => a.daysLeft - b.daysLeft);
    const n = await notify({
      userId: user.id,
      dealId: deal.id,
      taskId: null,
      kind: "overdue",
      title: overdueSummaryTitle(deal, overdue.length, lang),
      body: overdueSummaryBody(overdue, missing, lang),
      daysLeft: overdue[0].daysLeft,
      severity: "critical",
      dedupeKey: `deal:${deal.id}:overdue:${t0}:${overdue[0].task.id}`,
      url: `/deals/${deal.id}`,
    });
    addReminderMarks(user.id, overdue.map((o) => ({ key: overdueKey(o.task.id), taskId: o.task.id })));
    if (n) created++;
  }
  return created;
}

/**
 * Reminder scheduler tick. For each open task with a valid due date: one notification for the smallest configured
 * threshold ≥ daysLeft that was not sent yet (dedupe `task:<id>:<threshold>`), and one overdue notice
 * (`task:<id>:overdue`). When several tasks of a deal become overdue in the same tick they share one summary
 * notification (`deal:<id>:overdue:<date>:<oldest task>`). A failure in one deal or user is logged and skipped.
 * Returns the number of notifications created.
 */
export async function tick(userId?: string): Promise<number> {
  const users: User[] = userId ? [getUser(userId)].filter((u): u is User => !!u) : listUsers();
  const t0 = today();
  let created = 0;
  for (const user of users) {
    let deals: Deal[];
    let thresholds: number[];
    let lang: Lang;
    try {
      const settings = getSettings(user.id);
      thresholds = [...new Set(settings.reminderDays)].filter((d) => Number.isFinite(d) && d >= 0).sort((a, b) => a - b);
      lang = settings.lang;
      deals = listDeals(user.orgId);
    } catch (err) {
      logTickError(`user ${user.id}`, err);
      continue;
    }
    for (const deal of deals) {
      try {
        created += await tickDeal(user, deal, thresholds, lang, t0);
      } catch (err) {
        logTickError(`deal ${deal.id}`, err);
      }
    }
  }
  return created;
}

function logTickError(what: string, err: unknown): void {
  console.error(`[aniq] reminder tick skipped ${what}: ${err instanceof Error ? err.message.slice(0, 200) : "error"}`);
}

/** Reminder tick for every member of an org (after roadmap changes). Never throws. */
export async function tickOrg(orgId: string): Promise<void> {
  try {
    for (const u of listUsers().filter((x) => x.orgId === orgId)) await tick(u.id);
  } catch (err) {
    console.error(`[aniq] reminder tick failed: ${err instanceof Error ? err.message.slice(0, 200) : "error"}`);
  }
}

/* ───────────── scheduler (started from src/instrumentation.ts) ───────────── */

declare global {
  var __aniqScheduler: ReturnType<typeof setInterval> | undefined;
}

export function startScheduler(): void {
  if (globalThis.__aniqScheduler) return;
  const minutes = Math.max(1, Number(process.env.ANIQ_SCHEDULER_MINUTES) || 10);
  const run = () =>
    tick().catch((err) => console.error(`[aniq] scheduler tick failed: ${err instanceof Error ? err.message.slice(0, 200) : "error"}`));
  void run();
  globalThis.__aniqScheduler = setInterval(run, minutes * 60_000);
  globalThis.__aniqScheduler.unref?.();
}
