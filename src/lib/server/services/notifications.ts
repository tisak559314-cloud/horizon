import { diffDays } from "@/lib/engine";
import type { AppNotification, Deal, DocType, Lang, RoadmapTask, User } from "@/lib/types";
import { listDeals } from "../repos/deals";
import { insertNotification } from "../repos/notifications";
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
  const prep = docs.length
    ? lang === "ru"
      ? ` Подготовьте: ${docs.join(", ")}.`
      : lang === "uz"
        ? ` Tayyorlang: ${docs.join(", ")}.`
        : ` Prepare: ${docs.join(", ")}.`
    : "";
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

/**
 * Reminder scheduler tick. For each open task with a due date: one notification for the smallest configured threshold
 * ≥ daysLeft that was not sent yet (dedupe `task:<id>:<threshold>`), and one overdue notice (`task:<id>:overdue`).
 * Returns the number of notifications created.
 */
export async function tick(userId?: string): Promise<number> {
  const users: User[] = userId ? [getUser(userId)].filter((u): u is User => !!u) : listUsers();
  const t0 = today();
  let created = 0;
  for (const user of users) {
    const settings = getSettings(user.id);
    const thresholds = [...new Set(settings.reminderDays)].filter((d) => Number.isFinite(d) && d >= 0).sort((a, b) => a - b);
    const lang = settings.lang;
    for (const deal of listDeals(user.orgId)) {
      const tasks = listTasks(deal.id).filter((t) => t.dueDate && t.status !== "done");
      if (!tasks.length) continue;
      const missing = missingRequired(deal.id);
      for (const task of tasks) {
        const daysLeft = diffDays(t0, task.dueDate!);
        let dedupeKey: string;
        if (daysLeft < 0) {
          dedupeKey = `task:${task.id}:overdue`;
        } else {
          const th = thresholds.find((x) => x >= daysLeft);
          if (th === undefined) continue;
          dedupeKey = `task:${task.id}:${th}`;
        }
        const n = await notify({
          userId: user.id,
          dealId: deal.id,
          taskId: task.id,
          kind: daysLeft < 0 ? "overdue" : "deadline",
          title: deadlineTitle(deal, task, daysLeft, lang),
          body: deadlineBody(task, daysLeft, missing, lang),
          daysLeft,
          severity: severityFor(task, daysLeft),
          dedupeKey,
          url: `/deals/${deal.id}`,
        });
        if (n) created++;
      }
    }
  }
  return created;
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
