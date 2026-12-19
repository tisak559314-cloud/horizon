/** Regression tests for the server fixes: dates, notifications of deleted deals, overdue summary, push, API 404. */
import Database from "better-sqlite3";
import { beforeAll, describe, expect, it, vi } from "vitest";
import * as register from "@/app/api/auth/register/route";
import * as deals from "@/app/api/deals/route";
import * as deal from "@/app/api/deals/[id]/route";
import * as tasksRoute from "@/app/api/deals/[id]/tasks/route";
import * as ics from "@/app/api/deals/[id]/calendar.ics/route";
import * as drafts from "@/app/api/deals/[id]/drafts/route";
import * as task from "@/app/api/tasks/[id]/route";
import * as notifications from "@/app/api/notifications/route";
import * as check from "@/app/api/notifications/check/route";
import * as subscribe from "@/app/api/push/subscribe/route";
import * as unknownApi from "@/app/api/[...path]/route";
import robots from "@/app/robots";
import { addDays } from "@/lib/engine";
import { getDb, migrate, MIGRATIONS, repairData } from "@/lib/server/db";
import { getDeal } from "@/lib/server/repos/deals";
import { deleteTask, getTask, insertTask } from "@/lib/server/repos/tasks";
import { dealSummary, listDealSummaries } from "@/lib/server/services/deals";
import { today } from "@/lib/server/util";
import type { AppNotification, DealSummary, RoadmapTask } from "@/lib/types";
import { Client, uniqueEmail } from "./helpers";

const a = new Client();
const b = new Client();

async function newDeal(c: Client, title: string): Promise<string> {
  const r = await c.call(deals.POST, "POST", "/api/deals", { body: { mode: "roadmap", title } });
  expect(r.status).toBe(201);
  return r.json.deal.id;
}

function addTask(dealId: string, title: string, dueDate: string | null): RoadmapTask {
  return insertTask({
    dealId, kind: "custom", title, description: null, dueDate, hard: false, status: "todo", responsible: null,
    docType: null, source: "user", dateBasis: null, order: 1000, completedAt: null,
  });
}

async function myNotifications(c: Client): Promise<{ list: AppNotification[]; unread: number }> {
  const r = await c.call(notifications.GET, "GET", "/api/notifications");
  expect(r.status).toBe(200);
  return { list: r.json.notifications, unread: r.json.unread };
}

beforeAll(async () => {
  for (const [c, org] of [[a, "Fix A"], [b, "Fix B"]] as const) {
    const r = await c.call(register.POST, "POST", "/api/auth/register", { body: { email: uniqueEmail("fix"), password: "secret123", name: org, orgName: org } });
    expect(r.status).toBe(201);
  }
});

describe("impossible dates (VAL-1, RM-1, AUTH-3, DD-4)", () => {
  it("the API refuses dates that are not on the calendar", async () => {
    const id = await newDeal(a, "dates");
    const t = await a.call(tasksRoute.POST, "POST", `/api/deals/${id}/tasks`, { params: { id }, body: { title: "x", dueDate: "2026-02-31" } });
    expect(t.status).toBe(400);
    expect(t.json.error.code).toBe("validation_error");
    for (const bad of ["9999-99-99", "0000-00-00", "2026-13-45"]) {
      const p = await a.call(deal.PATCH, "PATCH", `/api/deals/${id}`, { params: { id }, body: { plannedShipmentDate: bad } });
      expect(p.status, bad).toBe(400);
    }
    const ok = await a.call(tasksRoute.POST, "POST", `/api/deals/${id}/tasks`, { params: { id }, body: { title: "ok", dueDate: addDays(today(), 5) } });
    expect(ok.status).toBe(201);
    const p = await a.call(task.PATCH, "PATCH", `/api/tasks/${ok.json.task.id}`, { params: { id: ok.json.task.id }, body: { dueDate: "2026-12-32" } });
    expect(p.status).toBe(400);
  });

  it("a bad date already stored does not break the list, the calendar or the reminders", async () => {
    const id = await newDeal(a, "bad stored date");
    const t = addTask(id, "Broken", addDays(today(), 3));
    addTask(id, "Fine", addDays(today(), 4));
    getDb().prepare("UPDATE tasks SET due_date = '2026-02-31' WHERE id = ?").run(t.id);

    const list = await a.call(deals.GET, "GET", "/api/deals");
    expect(list.status).toBe(200);
    const s: DealSummary = list.json.deals.find((d: DealSummary) => d.id === id);
    expect(s.nextDeadline?.title).toBe("Fine");

    const cal = await a.call(ics.GET, "GET", `/api/deals/${id}/calendar.ics`, { params: { id } });
    expect(cal.status).toBe(200);
    expect(cal.text).not.toContain("20260231");
    expect(cal.text).toContain(`DTSTART;VALUE=DATE:${addDays(today(), 4).replace(/-/g, "")}`);
    expect(cal.text).not.toMatch(/@0\.0\.0\.0|@localhost/);

    const chk = await a.call(check.POST, "POST", "/api/notifications/check");
    expect(chk.status).toBe(200);

    // startup repair clears the impossible date
    repairData(getDb());
    expect(getTask(t.id)?.dueDate).toBeNull();
    expect(getTask(t.id)?.title).toBe("Broken");
  });

  it("one deal whose summary throws does not take the list down (EXTRA-1)", async () => {
    const id = await newDeal(a, "explodes");
    const orgId = getDeal(id)!.orgId;
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const list = listDealSummaries(orgId, (d) => {
      if (d.id === id) throw new Error("boom");
      return dealSummary(d);
    });
    spy.mockRestore();
    const broken = list.find((d) => d.id === id)!;
    expect(broken.title).toBe("explodes");
    expect(broken.nextDeadline).toBeNull();
    expect(broken.progress).toEqual({ done: 0, total: 0 });
    expect(list.length).toBeGreaterThan(1);
  });
});

describe("overdue on the deal card (RM-5)", () => {
  it("summary carries the overdue count and the oldest overdue task", async () => {
    const id = await newDeal(a, "rm5");
    addTask(id, "Older", addDays(today(), -5));
    addTask(id, "Old", addDays(today(), -2));
    addTask(id, "Next", addDays(today(), 2));
    const s = dealSummary(getDeal(id)!);
    expect(s.overdueCount).toBe(2);
    expect(s.oldestOverdue).toMatchObject({ title: "Older", date: addDays(today(), -5), daysLeft: -5 });
    expect(s.nextDeadline).toMatchObject({ title: "Next", daysLeft: 2 });
    const clean = dealSummary(getDeal(await newDeal(a, "rm5-clean"))!);
    expect(clean.overdueCount).toBe(0);
    expect(clean.oldestOverdue).toBeNull();
  });
});

describe("overdue flood (CF-8)", () => {
  it("several tasks overdue at once → one summary notification; a later one gets its own", async () => {
    const id = await newDeal(b, "flood");
    for (let i = 1; i <= 12; i++) addTask(id, `Task ${i}`, addDays(today(), -20 + i));
    const r = await b.call(check.POST, "POST", "/api/notifications/check");
    expect(r.status).toBe(200);
    let mine = (await myNotifications(b)).list.filter((n) => n.dealId === id && n.kind === "overdue");
    expect(mine.length).toBe(1);
    expect(mine[0].taskId).toBeNull();
    expect(mine[0].body).toContain("12");
    expect(mine[0].body).toContain("«Task 1»");
    expect(mine[0].severity).toBe("critical");

    expect((await b.call(check.POST, "POST", "/api/notifications/check")).json.created).toBe(0);

    const late = addTask(id, "Late", addDays(today(), -1));
    await b.call(check.POST, "POST", "/api/notifications/check");
    mine = (await myNotifications(b)).list.filter((n) => n.dealId === id && n.kind === "overdue");
    expect(mine.length).toBe(2);
    expect(mine.find((n) => n.taskId === late.id)?.body).toContain("«Late»");
  });
});

describe("notifications of deleted deals and tasks (AUTH-1, CRIT-1, DD-1)", () => {
  it("deleting a deal removes its notifications and the unread count drops", async () => {
    const id = await newDeal(b, "to delete");
    addTask(id, "Soon", addDays(today(), 1));
    addTask(id, "Gone", addDays(today(), -3));
    await b.call(check.POST, "POST", "/api/notifications/check");
    const before = await myNotifications(b);
    const ofDeal = before.list.filter((n) => n.dealId === id);
    expect(ofDeal.length).toBe(2);

    const del = await b.call(deal.DELETE, "DELETE", `/api/deals/${id}`, { params: { id } });
    expect(del.status).toBe(200);
    const after = await myNotifications(b);
    expect(after.list.some((n) => n.dealId === id)).toBe(false);
    expect(after.unread).toBe(before.unread - ofDeal.filter((n) => !n.read).length);
    expect((getDb().prepare("SELECT COUNT(*) AS n FROM notifications WHERE deal_id = ?").get(id) as { n: number }).n).toBe(0);
  });

  it("deleting a task removes its notifications", async () => {
    const id = await newDeal(b, "task delete");
    const t = addTask(id, "Soon", addDays(today(), 1));
    await b.call(check.POST, "POST", "/api/notifications/check");
    expect((await myNotifications(b)).list.some((n) => n.taskId === t.id)).toBe(true);
    deleteTask(t.id);
    expect((await myNotifications(b)).list.some((n) => n.taskId === t.id)).toBe(false);
  });

  it("moving a task's date releases its reminders: the next check reminds about the new date (CRIT-7)", async () => {
    const id = await newDeal(b, "task move");
    const t = addTask(id, "Move me", addDays(today(), 1));
    await b.call(check.POST, "POST", "/api/notifications/check");
    const first = (await myNotifications(b)).list.filter((n) => n.taskId === t.id);
    expect(first.length).toBe(1);
    // same date again: nothing new
    await b.call(check.POST, "POST", "/api/notifications/check");
    expect((await myNotifications(b)).list.filter((n) => n.taskId === t.id).length).toBe(1);
    // the route already ticks after a date change; the new reminder names the new date, the old one stays as history
    const moved = addDays(today(), 2);
    const r = await b.call(task.PATCH, "PATCH", `/api/tasks/${t.id}`, { params: { id: t.id }, body: { dueDate: moved } });
    expect(r.status).toBe(200);
    const after = (await myNotifications(b)).list.filter((n) => n.taskId === t.id);
    expect(after.length).toBe(2);
    const [dd, mm, yyyy] = [moved.slice(8, 10), moved.slice(5, 7), moved.slice(0, 4)];
    expect(after.some((n) => n.body.includes(`${dd}.${mm}.${yyyy}`))).toBe(true);
    // an unchanged date (e.g. a status change) keeps the keys
    await b.call(task.PATCH, "PATCH", `/api/tasks/${t.id}`, { params: { id: t.id }, body: { status: "in_progress" } });
    expect((await myNotifications(b)).list.filter((n) => n.taskId === t.id).length).toBe(2);
  });

  it("orphans written before the fix are hidden from the list and count, then removed on start", async () => {
    const db = getDb();
    const me = (await myNotifications(b));
    const userId = (db.prepare("SELECT user_id FROM notifications WHERE id = ?").get(me.list[0].id) as { user_id: string }).user_id;
    db.pragma("foreign_keys = OFF");
    db.prepare(
      `INSERT INTO notifications (id, user_id, deal_id, task_id, kind, title, body, days_left, severity, read, dedupe_key, url, created_at)
       VALUES ('ntf_orphan', ?, 'deal_gone', NULL, 'overdue', 'x', 'y', -1, 'critical', 0, 'orphan', '/deals/deal_gone', ?)`,
    ).run(userId, new Date().toISOString());
    db.pragma("foreign_keys = ON");
    const now = await myNotifications(b);
    expect(now.list.some((n) => n.id === "ntf_orphan")).toBe(false);
    expect(now.unread).toBe(me.unread);
    repairData(db);
    expect(db.prepare("SELECT 1 FROM notifications WHERE id = 'ntf_orphan'").get()).toBeUndefined();
  });

  it("migration 2 drops existing orphans and makes notifications cascade with their deal", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    db.exec(MIGRATIONS[0]);
    db.pragma("user_version = 1");
    const now = new Date().toISOString();
    db.prepare("INSERT INTO orgs VALUES ('o', 'O', ?)").run(now);
    db.prepare("INSERT INTO users (id, org_id, email, name, password_hash, created_at) VALUES ('u', 'o', 'e', 'n', 'h', ?)").run(now);
    db.prepare("INSERT INTO deals (id, org_id, title, mode, created_at) VALUES ('d', 'o', 't', 'roadmap', ?)").run(now);
    const ins = db.prepare(
      "INSERT INTO notifications (id, user_id, deal_id, task_id, kind, title, body, severity, created_at) VALUES (?, 'u', ?, NULL, 'system', 't', 'b', 'info', ?)",
    );
    ins.run("live", "d", now);
    ins.run("orphan", "deal_gone", now);
    ins.run("nodeal", null, now);
    migrate(db);
    expect(db.pragma("user_version", { simple: true })).toBe(MIGRATIONS.length);
    expect((db.prepare("SELECT id FROM notifications ORDER BY id").all() as Array<{ id: string }>).map((r) => r.id)).toEqual(["live", "nodeal"]);
    db.prepare("DELETE FROM deals WHERE id = 'd'").run();
    expect((db.prepare("SELECT id FROM notifications").all() as Array<{ id: string }>).map((r) => r.id)).toEqual(["nodeal"]);
    db.close();
  });
});

describe("push subscriptions (SEC-3)", () => {
  const keys = {
    p256dh: Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 9)]).toString("base64url"),
    auth: Buffer.alloc(16, 1).toString("base64url"),
  };
  const endpoint = `https://fcm.googleapis.com/fcm/send/test-${Date.now()}`;

  it("refuses internal endpoints and never moves another user's endpoint", async () => {
    const ssrf = await a.call(subscribe.POST, "POST", "/api/push/subscribe", { body: { subscription: { endpoint: "http://127.0.0.1:22/", keys } } });
    expect(ssrf.status).toBe(400);
    expect((await a.call(subscribe.POST, "POST", "/api/push/subscribe", { body: { subscription: { endpoint, keys } } })).status).toBe(200);
    expect((await a.call(subscribe.POST, "POST", "/api/push/subscribe", { body: { subscription: { endpoint, keys } } })).status).toBe(200);
    const steal = await b.call(subscribe.POST, "POST", "/api/push/subscribe", { body: { subscription: { endpoint, keys } } });
    expect(steal.status).toBe(409);
    expect(steal.json.error.code).toBe("push_endpoint_taken");
    const owner = getDb().prepare("SELECT u.name FROM push_subscriptions p JOIN users u ON u.id = p.user_id WHERE p.endpoint = ?").get(endpoint) as { name: string };
    expect(owner.name).toBe("Fix A");
    expect((await b.call(subscribe.DELETE, "DELETE", "/api/push/subscribe", { body: { endpoint } })).json.removed).toBe(0);
    expect((await a.call(subscribe.DELETE, "DELETE", "/api/push/subscribe", { body: { endpoint } })).json.removed).toBe(1);
  });
});

describe("drafts (AI-12)", () => {
  it("an invoice with quantity 0 is refused before any AI call", async () => {
    const id = await newDeal(a, "draft");
    const r = await a.call(drafts.POST, "POST", `/api/deals/${id}/drafts`, { params: { id }, body: { docType: "INVOICE", input: { quantity: 0, unitPrice: 5 } } });
    expect(r.status).toBe(400);
    expect(r.json.error.message).toContain("input.quantity");
  });
});

describe("unknown API paths and robots (HEALTH-1)", () => {
  it("answers JSON 404 for any method", async () => {
    for (const [m, h] of [["GET", unknownApi.GET], ["POST", unknownApi.POST], ["DELETE", unknownApi.DELETE]] as const) {
      const r = await a.call(h, m, "/api/nonexistent");
      expect(r.status).toBe(404);
      expect(r.headers.get("content-type")).toContain("application/json");
      expect(r.json.error.code).toBe("not_found");
    }
  });

  it("robots.txt keeps crawlers out of the API and private pages", () => {
    const r = robots();
    const rule = Array.isArray(r.rules) ? r.rules[0] : r.rules;
    expect(rule.disallow).toEqual(expect.arrayContaining(["/api/", "/deals", "/settings", "/notifications"]));
  });
});
