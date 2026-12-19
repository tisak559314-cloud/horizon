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

export function listNotifications(userId: string, limit = 100): AppNotification[] {
  return (
    getDb().prepare("SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?").all(userId, limit) as NRow[]
  ).map(toN);
}

export function unreadCount(userId: string): number {
  return (getDb().prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read = 0").get(userId) as { n: number }).n;
}

export function hasDedupe(userId: string, key: string): boolean {
  return !!getDb().prepare("SELECT 1 FROM notifications WHERE user_id = ? AND dedupe_key = ?").get(userId, key);
}

/** Inserts unless a notification with the same (user, dedupeKey) exists. Returns null when deduped. */
export function insertNotification(n: Omit<AppNotification, "id" | "createdAt" | "read">): AppNotification | null {
  const id = newId("ntf_");
  const res = getDb()
    .prepare(
      `INSERT OR IGNORE INTO notifications (id, user_id, deal_id, task_id, kind, title, body, days_left, severity, read, dedupe_key, url, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
    )
    .run(id, n.userId, n.dealId, n.taskId, n.kind, n.title, n.body, n.daysLeft, n.severity, n.dedupeKey, n.url, nowIso());
  if (res.changes === 0) return null;
  return toN(getDb().prepare("SELECT * FROM notifications WHERE id = ?").get(id) as NRow);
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

export function upsertPushSub(userId: string, endpoint: string, p256dh: string, auth: string): void {
  getDb()
    .prepare(
      `INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth`,
    )
    .run(newId("push_"), userId, endpoint, p256dh, auth, nowIso());
}

export function deletePushSub(id: string): void {
  getDb().prepare("DELETE FROM push_subscriptions WHERE id = ?").run(id);
}
