import type { Lang, Org, User, UserSettings } from "@/lib/types";
import { DEFAULT_CHANNELS, DEFAULT_REMINDER_DAYS, getDb, insertDefaultSettings } from "../db";
import { fromJson, newId, nowIso } from "../util";

type UserRow = {
  id: string;
  org_id: string;
  email: string;
  name: string;
  role: User["role"];
  password_hash: string;
  created_at: string;
};

function toUser(r: UserRow): User {
  return { id: r.id, orgId: r.org_id, email: r.email, name: r.name, role: r.role, createdAt: r.created_at };
}

export function getUser(id: string): User | null {
  const r = getDb().prepare("SELECT * FROM users WHERE id = ?").get(id) as UserRow | undefined;
  return r ? toUser(r) : null;
}

export function getUserWithHash(email: string): { user: User; hash: string } | null {
  const r = getDb().prepare("SELECT * FROM users WHERE email = ?").get(email.trim().toLowerCase()) as UserRow | undefined;
  return r ? { user: toUser(r), hash: r.password_hash } : null;
}

export function listUsers(): User[] {
  return (getDb().prepare("SELECT * FROM users ORDER BY created_at").all() as UserRow[]).map(toUser);
}

export function listOrgUsers(orgId: string): User[] {
  return (getDb().prepare("SELECT * FROM users WHERE org_id = ? ORDER BY created_at").all(orgId) as UserRow[]).map(toUser);
}

export function createOrgWithUser(opts: { email: string; name: string; orgName: string; passwordHash: string; lang?: Lang }): User {
  const db = getDb();
  const now = nowIso();
  const orgId = newId("org_");
  const userId = newId("usr_");
  db.transaction(() => {
    db.prepare("INSERT INTO orgs (id, name, created_at) VALUES (?, ?, ?)").run(orgId, opts.orgName, now);
    db.prepare(
      "INSERT INTO users (id, org_id, email, name, role, password_hash, created_at) VALUES (?, ?, ?, ?, 'admin', ?, ?)",
    ).run(userId, orgId, opts.email.trim().toLowerCase(), opts.name, opts.passwordHash, now);
    insertDefaultSettings(db, userId, opts.lang ?? "ru");
  })();
  return getUser(userId)!;
}

export function getOrg(id: string): Org | null {
  const r = getDb().prepare("SELECT * FROM orgs WHERE id = ?").get(id) as { id: string; name: string; created_at: string } | undefined;
  return r ? { id: r.id, name: r.name, createdAt: r.created_at } : null;
}

type SettingsRow = { user_id: string; lang: Lang; reminder_days: string; channels: string; telegram_chat_id: string | null };

export function getSettings(userId: string): UserSettings {
  const db = getDb();
  let r = db.prepare("SELECT * FROM settings WHERE user_id = ?").get(userId) as SettingsRow | undefined;
  if (!r) {
    insertDefaultSettings(db, userId, "ru");
    r = db.prepare("SELECT * FROM settings WHERE user_id = ?").get(userId) as SettingsRow;
  }
  return {
    userId: r.user_id,
    lang: r.lang,
    reminderDays: fromJson<number[]>(r.reminder_days, DEFAULT_REMINDER_DAYS),
    channels: { ...DEFAULT_CHANNELS, ...fromJson<Partial<UserSettings["channels"]>>(r.channels, {}) },
    telegramChatId: r.telegram_chat_id,
  };
}

export function updateSettings(userId: string, patch: Partial<Omit<UserSettings, "userId">>): UserSettings {
  const cur = getSettings(userId);
  const next: UserSettings = {
    ...cur,
    ...patch,
    channels: { ...cur.channels, ...(patch.channels ?? {}) },
    userId,
  };
  if (patch.reminderDays) {
    next.reminderDays = [...new Set(patch.reminderDays.map((d) => Math.round(d)))].filter((d) => d >= 0 && d <= 365).sort((a, b) => b - a);
  }
  getDb()
    .prepare("UPDATE settings SET lang = ?, reminder_days = ?, channels = ?, telegram_chat_id = ? WHERE user_id = ?")
    .run(next.lang, JSON.stringify(next.reminderDays), JSON.stringify(next.channels), next.telegramChatId, userId);
  return getSettings(userId);
}
