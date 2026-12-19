import type { AppNotification } from "@/lib/types";
import { getDb } from "../db";
import { newId, nowIso } from "../util";

type NRow = {
  id: string;
  user_id: string;
  deal_id: string | null;
  task_id: string | null;
  kind: AppNotification["kind"];
  title: string;
  body: string;
  days_left: number | null;
  severity: AppNotification["severity"];
  read: number;
  dedupe_key: string | null;
  url: string | null;
  created_at: string;
};

function toN(r: NRow): AppNotification {
  return {
    id: r.id,
    userId: r.user_id,
    dealId: r.deal_id,
    taskId: r.task_id,
    kind: r.kind,
    title: r.title,
    body: r.body,
    daysLeft: r.days_left,
    severity: r.severity,
    read: !!r.read,
    dedupeKey: r.dedupe_key,
    url: r.url,
    createdAt: r.created_at,
  };
}

/** Only rows whose deal / task still exists (guard on top of the ON DELETE CASCADE from migration 2). */
const LIVE = `(deal_id IS NULL OR EXISTS (SELECT 1 FROM deals d WHERE d.id = notifications.deal_id))
  AND (task_id IS NULL OR EXISTS (SELECT 1 FROM tasks t WHERE t.id = notifications.task_id))`;

export function listNotifications(userId: string, limit = 100): AppNotification[] {
  return (
    getDb()
      .prepare(`SELECT * FROM notifications WHERE user_id = ? AND ${LIVE} ORDER BY created_at DESC, rowid DESC LIMIT ?`)
      .all(userId, limit) as NRow[]
  ).map(toN);
}

export function unreadCount(userId: string): number {
  return (getDb().prepare(`SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read = 0 AND ${LIVE}`).get(userId) as { n: number }).n;
}

export function hasDedupe(userId: string, key: string): boolean {
  return !!getDb().prepare("SELECT 1 FROM notifications WHERE user_id = ? AND dedupe_key = ?").get(userId, key);
}

/**
 * Inserts unless a notification with the same (user, dedupeKey) exists, or its deal / task is gone (a background
 * job may finish after the deal was deleted). Returns null when nothing was inserted.
 */
export function insertNotification(n: Omit<AppNotification, "id" | "createdAt" | "read">): AppNotification | null {
  const id = newId("ntf_");
  const res = getDb()
    .prepare(
      `INSERT OR IGNORE INTO notifications (id, user_id, deal_id, task_id, kind, title, body, days_left, severity, read, dedupe_key, url, created_at)
       SELECT @id, @userId, @dealId, @taskId, @kind, @title, @body, @daysLeft, @severity, 0, @dedupeKey, @url, @createdAt
       WHERE (@dealId IS NULL OR EXISTS (SELECT 1 FROM deals WHERE id = @dealId))
         AND (@taskId IS NULL OR EXISTS (SELECT 1 FROM tasks WHERE id = @taskId))`,
    )
    .run({
      id,
      userId: n.userId,
      dealId: n.dealId,
      taskId: n.taskId,
      kind: n.kind,
      title: n.title,
      body: n.body,
      daysLeft: n.daysLeft,
      severity: n.severity,
      dedupeKey: n.dedupeKey,
      url: n.url,
      createdAt: nowIso(),
    });
  if (res.changes === 0) return null;
  return toN(getDb().prepare("SELECT * FROM notifications WHERE id = ?").get(id) as NRow);
}

/* ───────────── reminder marks: "this reminder was already covered" without a notification row of its own ───────────── */

export function hasReminderMark(userId: string, key: string): boolean {
  return !!getDb().prepare("SELECT 1 FROM reminder_marks WHERE user_id = ? AND key = ?").get(userId, key);
}

export function addReminderMarks(userId: string, marks: Array<{ key: string; taskId: string | null }>): void {
  const db = getDb();
  const stmt = db.prepare(
    `INSERT OR IGNORE INTO reminder_marks (user_id, key, task_id, created_at)
     SELECT ?, ?, ?, ? WHERE ? IS NULL OR EXISTS (SELECT 1 FROM tasks WHERE id = ?)`,
  );
  const now = nowIso();
  db.transaction(() => {
    for (const m of marks) stmt.run(userId, m.key, m.taskId, now, m.taskId, m.taskId);
  })();
}

/** Every notification of a deal (all users). Used inside deleteDeal's transaction. */
export function deleteNotificationsOfDeal(dealId: string): number {
  return getDb().prepare("DELETE FROM notifications WHERE deal_id = ?").run(dealId).changes;
}

/** Every notification and reminder mark of a task (all users). */
export function deleteNotificationsOfTask(taskId: string): number {
  const db = getDb();
  db.prepare("DELETE FROM reminder_marks WHERE task_id = ?").run(taskId);
  return db.prepare("DELETE FROM notifications WHERE task_id = ?").run(taskId).changes;
}

/**
 * A task's due date moved: its sent reminders stay in the list as history, but their dedupe keys
 * (`task:<id>:<threshold>` / `task:<id>:overdue`) and reminder marks are released, so reminders follow the new date.
 */
export function releaseTaskReminders(taskId: string): number {
  const db = getDb();
  const prefix = `task:${taskId}:`;
  let n = 0;
  db.transaction(() => {
    db.prepare("DELETE FROM reminder_marks WHERE task_id = ?").run(taskId);
    n = db
      .prepare("UPDATE notifications SET dedupe_key = NULL WHERE task_id = ? AND substr(dedupe_key, 1, length(?)) = ?")
      .run(taskId, prefix, prefix).changes;
  })();
  return n;
}

export function markRead(userId: string, ids: string[] | "all"): number {
  const db = getDb();
  if (ids === "all") return db.prepare("UPDATE notifications SET read = 1 WHERE user_id = ? AND read = 0").run(userId).changes;
  const stmt = db.prepare("UPDATE notifications SET read = 1 WHERE user_id = ? AND id = ?");
  let n = 0;
  db.transaction(() => {
    for (const id of ids) n += stmt.run(userId, id).changes;
  })();
  return n;
}

/* ───────────── push subscriptions ───────────── */

export interface PushSub {
  id: string;
  userId: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

export function listPushSubs(userId: string): PushSub[] {
  return (
    getDb().prepare("SELECT id, user_id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ?").all(userId) as Array<{
      id: string;
      user_id: string;
      endpoint: string;
      p256dh: string;
      auth: string;
    }>
  ).map((r) => ({ id: r.id, userId: r.user_id, endpoint: r.endpoint, p256dh: r.p256dh, auth: r.auth }));
}

/**
 * Saves the browser's subscription for this user. An endpoint already registered to another account is never
 * moved over (that would let anyone who learns an endpoint hijack someone else's reminders): returns "taken".
 */
export function upsertPushSub(userId: string, endpoint: string, p256dh: string, auth: string): "saved" | "taken" {
  const res = getDb()
    .prepare(
      `INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth
       WHERE push_subscriptions.user_id = excluded.user_id`,
    )
    .run(newId("push_"), userId, endpoint, p256dh, auth, nowIso());
  return res.changes > 0 ? "saved" : "taken";
}

/** Removes this user's subscription with that endpoint (no-op for other users' endpoints). */
export function deletePushSubByEndpoint(userId: string, endpoint: string): number {
  return getDb().prepare("DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?").run(userId, endpoint).changes;
}

export function deletePushSub(id: string): void {
  getDb().prepare("DELETE FROM push_subscriptions WHERE id = ?").run(id);
}
