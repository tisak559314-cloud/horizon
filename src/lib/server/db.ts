import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import bcrypt from "bcryptjs";
import { isPlausibleIso } from "@/lib/engine/dates";
import { dataDir, newId, nowIso } from "./util";

export type Db = Database.Database;

/** Ordered schema migrations. Never edit a shipped entry — append a new one. */
export const MIGRATIONS: string[] = [
  /* 1 — initial schema */ `
  CREATE TABLE orgs (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE users (
    id TEXT PRIMARY KEY,
    org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'manager',
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE sessions (
    id TEXT PRIMARY KEY,               -- sha256 of the cookie token
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );
  CREATE TABLE settings (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    lang TEXT NOT NULL DEFAULT 'ru',
    reminder_days TEXT NOT NULL,
    channels TEXT NOT NULL,
    telegram_chat_id TEXT
  );
  CREATE TABLE deals (
    id TEXT PRIMARY KEY,
    org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    title_auto INTEGER NOT NULL DEFAULT 0,
    mode TEXT NOT NULL,
    lc_number TEXT,
    report_language TEXT NOT NULL DEFAULT 'ru',
    transport_mode TEXT NOT NULL DEFAULT 'road',
    bank_name TEXT,
    bank_role TEXT NOT NULL DEFAULT 'unknown',
    planned_presentation_date TEXT,
    planned_shipment_date TEXT,
    timezone TEXT NOT NULL DEFAULT 'Asia/Tashkent',
    created_at TEXT NOT NULL,
    created_by TEXT
  );
  CREATE INDEX deals_org ON deals(org_id);
  CREATE TABLE document_versions (
    id TEXT PRIMARY KEY,
    deal_id TEXT NOT NULL REFERENCES deals(id) ON DELETE CASCADE,
    org_id TEXT NOT NULL,
    doc_type TEXT NOT NULL,
    document_key TEXT NOT NULL,
    label TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    previous_version_id TEXT,
    filename TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    sha256 TEXT NOT NULL,
    pages INTEGER,
    issuer TEXT,
    source TEXT NOT NULL,
    status TEXT NOT NULL,
    status_message TEXT,
    extractor TEXT,
    superseded INTEGER NOT NULL DEFAULT 0,
    requested_doc_type TEXT,
    replaces_document_key TEXT,
    text_pages TEXT,
    warnings TEXT,
    created_at TEXT NOT NULL,
    created_by TEXT
  );
  CREATE INDEX docs_deal ON document_versions(deal_id);
  CREATE TABLE facts (
    id TEXT PRIMARY KEY,
    document_version_id TEXT NOT NULL REFERENCES document_versions(id) ON DELETE CASCADE,
    ord INTEGER NOT NULL DEFAULT 0,
    field TEXT NOT NULL,
    item_key TEXT,
    value_type TEXT NOT NULL,
    raw_text TEXT,
    value TEXT,
    unit TEXT,
    page INTEGER,
    bbox TEXT,
    quote TEXT,
    confidence REAL,
    status TEXT NOT NULL,
    source TEXT NOT NULL,
    confirmed_by TEXT,
    confirmed_at TEXT,
    note TEXT
  );
  CREATE INDEX facts_doc ON facts(document_version_id);
  CREATE TABLE fact_history (
    id TEXT PRIMARY KEY,
    fact_id TEXT NOT NULL REFERENCES facts(id) ON DELETE CASCADE,
    old_value TEXT,
    new_value TEXT,
    old_status TEXT NOT NULL,
    new_status TEXT NOT NULL,
    reason TEXT,
    user_id TEXT,
    at TEXT NOT NULL
  );
  CREATE INDEX fact_history_fact ON fact_history(fact_id);
  CREATE TABLE lc_versions (
    id TEXT PRIMARY KEY,
    deal_id TEXT NOT NULL REFERENCES deals(id) ON DELETE CASCADE,
    document_version_id TEXT,
    terms TEXT NOT NULL,
    confirmed INTEGER NOT NULL DEFAULT 0,
    confirmed_by TEXT,
    seq INTEGER NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX lc_deal ON lc_versions(deal_id);
  CREATE TABLE amendments (
    id TEXT PRIMARY KEY,
    deal_id TEXT NOT NULL REFERENCES deals(id) ON DELETE CASCADE,
    number INTEGER NOT NULL,
    date TEXT,
    status TEXT NOT NULL,
    text TEXT NOT NULL,
    changes TEXT NOT NULL,
    document_version_id TEXT,
    created_at TEXT NOT NULL
  );
  CREATE TABLE check_runs (
    id TEXT PRIMARY KEY,
    deal_id TEXT NOT NULL REFERENCES deals(id) ON DELETE CASCADE,
    seq INTEGER NOT NULL,
    idempotency_key TEXT,
    input_version_ids TEXT NOT NULL,
    lc_version_id TEXT,
    rules_version TEXT NOT NULL,
    status TEXT NOT NULL,
    error TEXT,
    result TEXT,
    ai_summary TEXT,
    stale INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    created_by TEXT
  );
  CREATE UNIQUE INDEX runs_idem ON check_runs(deal_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
  CREATE INDEX runs_deal ON check_runs(deal_id, seq);
  CREATE TABLE tasks (
    id TEXT PRIMARY KEY,
    deal_id TEXT NOT NULL REFERENCES deals(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    due_date TEXT,
    hard INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'todo',
    responsible TEXT,
    doc_type TEXT,
    source TEXT NOT NULL,
    date_basis TEXT,
    ord INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    completed_at TEXT
  );
  CREATE INDEX tasks_deal ON tasks(deal_id);
  CREATE TABLE notifications (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    deal_id TEXT,
    task_id TEXT,
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    days_left INTEGER,
    severity TEXT NOT NULL,
    read INTEGER NOT NULL DEFAULT 0,
    dedupe_key TEXT,
    url TEXT,
    created_at TEXT NOT NULL
  );
  CREATE UNIQUE INDEX notif_dedupe ON notifications(user_id, dedupe_key) WHERE dedupe_key IS NOT NULL;
  CREATE INDEX notif_user ON notifications(user_id, created_at);
  CREATE TABLE push_subscriptions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    endpoint TEXT NOT NULL UNIQUE,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE drafts (
    id TEXT PRIMARY KEY,
    deal_id TEXT NOT NULL REFERENCES deals(id) ON DELETE CASCADE,
    doc_type TEXT NOT NULL,
    data TEXT NOT NULL,
    attached_document_version_id TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX drafts_deal ON drafts(deal_id);
  CREATE TABLE audit_log (
    id TEXT PRIMARY KEY,
    org_id TEXT,
    user_id TEXT,
    action TEXT NOT NULL,
    entity TEXT NOT NULL,
    entity_id TEXT,
    detail TEXT,
    at TEXT NOT NULL
  );
  CREATE INDEX audit_org ON audit_log(org_id, at);
  `,
  /* 2 — notifications follow their deal / task (ON DELETE CASCADE); orphans of already deleted deals and tasks are
         dropped. reminder_marks remembers tasks already covered by a per-deal summary reminder. */ `
  CREATE TABLE notifications_v2 (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    deal_id TEXT REFERENCES deals(id) ON DELETE CASCADE,
    task_id TEXT REFERENCES tasks(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    days_left INTEGER,
    severity TEXT NOT NULL,
    read INTEGER NOT NULL DEFAULT 0,
    dedupe_key TEXT,
    url TEXT,
    created_at TEXT NOT NULL
  );
  INSERT INTO notifications_v2 (rowid, id, user_id, deal_id, task_id, kind, title, body, days_left, severity, read, dedupe_key, url, created_at)
    SELECT rowid, id, user_id, deal_id, task_id, kind, title, body, days_left, severity, read, dedupe_key, url, created_at
    FROM notifications
    WHERE (deal_id IS NULL OR deal_id IN (SELECT id FROM deals))
      AND (task_id IS NULL OR task_id IN (SELECT id FROM tasks));
  DROP TABLE notifications;
  ALTER TABLE notifications_v2 RENAME TO notifications;
  CREATE UNIQUE INDEX notif_dedupe ON notifications(user_id, dedupe_key) WHERE dedupe_key IS NOT NULL;
  CREATE INDEX notif_user ON notifications(user_id, created_at);
  CREATE INDEX notif_deal ON notifications(deal_id);
  CREATE INDEX notif_task ON notifications(task_id);
  CREATE TABLE reminder_marks (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    key TEXT NOT NULL,
    task_id TEXT REFERENCES tasks(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    PRIMARY KEY (user_id, key)
  );
  `,
];

export const DEMO_EMAIL = "demo@aniq.uz";
export const DEMO_PASSWORD = "demo12345";

export const DEFAULT_REMINDER_DAYS = [14, 10, 7, 3, 1, 0];
export const DEFAULT_CHANNELS = { inapp: true, push: true, telegram: false };

declare global {
  var __aniqDb: Db | undefined;
}

export function migrate(db: Db): void {
  const current = db.pragma("user_version", { simple: true }) as number;
  for (let v = current; v < MIGRATIONS.length; v++) {
    db.transaction(() => {
      db.exec(MIGRATIONS[v]);
      db.pragma(`user_version = ${v + 1}`);
    })();
  }
}

/**
 * Idempotent clean-up run on every start (cheap: a few small scans).
 * - Notifications whose deal or task no longer exists (rows written before migration 2 or with foreign_keys off).
 * - Impossible stored dates ("2026-02-31", "9999-99-99"…, accepted by the API before DateZ checked the calendar):
 *   they are cleared to NULL, so the task shows "no date" instead of breaking lists, reminders and calendar export.
 */
export function repairData(db: Db): void {
  try {
    const orphans = db
      .prepare(
        `DELETE FROM notifications
         WHERE (deal_id IS NOT NULL AND deal_id NOT IN (SELECT id FROM deals))
            OR (task_id IS NOT NULL AND task_id NOT IN (SELECT id FROM tasks))`,
      )
      .run().changes;
    let dates = 0;
    const fix = (table: string, col: string) => {
      const rows = db.prepare(`SELECT id, ${col} AS v FROM ${table} WHERE ${col} IS NOT NULL`).all() as Array<{ id: string; v: unknown }>;
      const upd = db.prepare(`UPDATE ${table} SET ${col} = NULL WHERE id = ?`);
      for (const r of rows) {
        if (typeof r.v === "string" && isPlausibleIso(r.v)) continue;
        upd.run(r.id);
        dates++;
      }
    };
    db.transaction(() => {
      fix("tasks", "due_date");
      fix("deals", "planned_shipment_date");
      fix("deals", "planned_presentation_date");
    })();
    if (orphans || dates) console.warn(`[aniq] repair: removed ${orphans} orphan notifications, cleared ${dates} invalid dates`);
  } catch (err) {
    console.error(`[aniq] repair failed: ${err instanceof Error ? err.message.slice(0, 200) : "error"}`);
  }
}

function seed(db: Db): void {
  const exists = db.prepare("SELECT 1 FROM users WHERE email = ?").get(DEMO_EMAIL);
  if (exists) return;
  const now = nowIso();
  const orgId = newId("org_");
  const userId = newId("usr_");
  db.transaction(() => {
    db.prepare("INSERT INTO orgs (id, name, created_at) VALUES (?, ?, ?)").run(orgId, "Azam Textile LLC", now);
    db.prepare(
      "INSERT INTO users (id, org_id, email, name, role, password_hash, created_at) VALUES (?, ?, ?, ?, 'admin', ?, ?)",
    ).run(userId, orgId, DEMO_EMAIL, "Дилноза", bcrypt.hashSync(DEMO_PASSWORD, 10), now);
    insertDefaultSettings(db, userId, "ru");
  })();
}

export function insertDefaultSettings(db: Db, userId: string, lang: string): void {
  db.prepare(
    "INSERT OR IGNORE INTO settings (user_id, lang, reminder_days, channels, telegram_chat_id) VALUES (?, ?, ?, ?, NULL)",
  ).run(userId, lang, JSON.stringify(DEFAULT_REMINDER_DAYS), JSON.stringify(DEFAULT_CHANNELS));
}

/** Process-wide SQLite connection (sync). `ANIQ_DB_PATH=":memory:"` in tests. */
export function getDb(): Db {
  if (globalThis.__aniqDb) return globalThis.__aniqDb;
  const file = process.env.ANIQ_DB_PATH || path.join(dataDir(), "aniq.db");
  if (file !== ":memory:") fs.mkdirSync(path.dirname(path.resolve(/*turbopackIgnore: true*/ file)), { recursive: true });
  const db = new Database(file);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");
  migrate(db);
  repairData(db);
  seed(db);
  globalThis.__aniqDb = db;
  return db;
}

/** Tests only: drop the singleton so the next getDb() opens a fresh database. */
export function resetDbForTests(): void {
  if (globalThis.__aniqDb) {
    try {
      globalThis.__aniqDb.close();
    } catch {
      /* ignore */
    }
  }
  globalThis.__aniqDb = undefined;
}
