import { beforeAll, describe, expect, it } from "vitest";
import * as register from "@/app/api/auth/register/route";
import * as demo from "@/app/api/deals/demo/route";
import * as deal from "@/app/api/deals/[id]/route";
import * as roadmap from "@/app/api/deals/[id]/roadmap/route";
import * as tasksRoute from "@/app/api/deals/[id]/tasks/route";
import * as ics from "@/app/api/deals/[id]/calendar.ics/route";
import * as task from "@/app/api/tasks/[id]/route";
import * as notifications from "@/app/api/notifications/route";
import * as read from "@/app/api/notifications/read/route";
import * as check from "@/app/api/notifications/check/route";
import { addDays } from "@/lib/engine";
import { today } from "@/lib/server/util";
import type { AppNotification, DealDetail } from "@/lib/types";
import { Client, uniqueEmail } from "./helpers";

const c = new Client();
let dealId = "";

beforeAll(async () => {
  await c.call(register.POST, "POST", "/api/auth/register", { body: { email: uniqueEmail("rm"), password: "secret123", name: "Дилноза", orgName: "Roadmap LLC" } });
  const d = await c.call(demo.POST, "POST", "/api/deals/demo", { body: { kind: "roadmap" } });
  expect(d.status).toBe(201);
  dealId = d.json.deal.id;
});

describe("roadmap + reminders", () => {
  it("LC only → roadmap with hard deadlines relative to today", async () => {
    const d: DealDetail = (await c.call(deal.GET, "GET", `/api/deals/${dealId}`, { params: { id: dealId } })).json;
    expect(d.deal.mode).toBe("roadmap");
    expect(d.effectiveTerms?.latestShipmentDate).toBe(addDays(today(), 10));
    const ship = d.tasks.find((t) => t.kind === "shipment");
    expect(ship?.dueDate).toBe(addDays(today(), 10));
    expect(ship?.hard).toBe(true);
    expect(d.tasks.some((t) => t.kind === "expiry")).toBe(true);
  });

  it("creates a «10 days» reminder and dedupes on the next tick", async () => {
    const r = await c.call(notifications.GET, "GET", "/api/notifications");
    expect(r.status).toBe(200);
    const list: AppNotification[] = r.json.notifications;
    const ten = list.find((n) => n.kind === "deadline" && n.daysLeft === 10);
    expect(ten, JSON.stringify(list.map((n) => n.body))).toBeTruthy();
    expect(ten!.body).toMatch(/Осталось 10 дней до «/);
    expect(ten!.body).toContain(".");
    expect(ten!.severity).toBe("warning"); // ≤10 days warning; hard ≤7 or any ≤3 critical
    expect(r.json.unread).toBe(list.length);

    const again = await c.call(check.POST, "POST", "/api/notifications/check");
    expect(again.status).toBe(200);
    expect(again.json.created).toBe(0);

    await c.call(read.POST, "POST", "/api/notifications/read", { body: { all: true } });
    const after = await c.call(notifications.GET, "GET", "/api/notifications");
    expect(after.json.unread).toBe(0);
  });

  it("regenerate preserves task status; user tasks are kept", async () => {
    const d: DealDetail = (await c.call(deal.GET, "GET", `/api/deals/${dealId}`, { params: { id: dealId } })).json;
    const first = d.tasks.find((t) => t.source === "rules" && !t.hard)!;
    const p = await c.call(task.PATCH, "PATCH", `/api/tasks/${first.id}`, { params: { id: first.id }, body: { status: "done" } });
    expect(p.json.task.status).toBe("done");
    expect(p.json.task.completedAt).toBeTruthy();
    const u = await c.call(tasksRoute.POST, "POST", `/api/deals/${dealId}/tasks`, { params: { id: dealId }, body: { title: "Позвонить в банк", dueDate: addDays(today(), 3) } });
    expect(u.status).toBe(201);

    const g = await c.call(roadmap.POST, "POST", `/api/deals/${dealId}/roadmap`, { params: { id: dealId } });
    expect(g.status).toBe(200);
    const again = g.json.tasks.find((t: { id: string }) => t.id === first.id);
    expect(again?.status).toBe("done");
    expect(g.json.tasks.some((t: { id: string }) => t.id === u.json.task.id)).toBe(true);
  });

  it("a planned shipment date is not a shipment: «Отгрузка» stays open and deadlines say «planned» (CF-3)", async () => {
    const planned = addDays(today(), 5);
    const p = await c.call(deal.PATCH, "PATCH", `/api/deals/${dealId}`, { params: { id: dealId }, body: { plannedShipmentDate: planned } });
    expect(p.status).toBe(200);
    const g = await c.call(roadmap.POST, "POST", `/api/deals/${dealId}/roadmap`, { params: { id: dealId } });
    expect(g.status).toBe(200);
    const ship = g.json.tasks.find((t: { kind: string }) => t.kind === "shipment");
    expect(ship?.status).not.toBe("done");
    expect(ship?.dateBasis ?? "").not.toMatch(/отгружено/);
    const d: DealDetail = (await c.call(deal.GET, "GET", `/api/deals/${dealId}`, { params: { id: dealId } })).json;
    expect(d.deadlines?.shipmentDate).toBe(planned);
    expect(d.deadlines?.shipmentSource).toBe("planned");
    await c.call(deal.PATCH, "PATCH", `/api/deals/${dealId}`, { params: { id: dealId }, body: { plannedShipmentDate: null } });
    const back: DealDetail = (await c.call(deal.GET, "GET", `/api/deals/${dealId}`, { params: { id: dealId } })).json;
    expect(back.deadlines?.shipmentSource).toBe("latest");
  });

  it("calendar.ics has events and VALARMs", async () => {
    const r = await c.call(ics.GET, "GET", `/api/deals/${dealId}/calendar.ics`, { params: { id: dealId } });
    expect(r.text).toContain("BEGIN:VCALENDAR");
    expect(r.text).toContain("BEGIN:VALARM");
    expect(r.text).toContain("TRIGGER:-P3D");
    expect(r.text).toContain("TRIGGER:-P1D");
    expect(r.text).toContain(`DTSTART;VALUE=DATE:${addDays(today(), 10).replace(/-/g, "")}`);
    expect(r.text.includes("\r\n")).toBe(true);
  });
});
