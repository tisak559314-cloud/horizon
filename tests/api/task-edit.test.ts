/** CRIT-7: the user's own roadmap tasks can be renamed, moved and deleted; tasks built from the LC cannot. */
import { beforeAll, describe, expect, it } from "vitest";
import * as register from "@/app/api/auth/register/route";
import * as demo from "@/app/api/deals/demo/route";
import * as deal from "@/app/api/deals/[id]/route";
import * as tasksRoute from "@/app/api/deals/[id]/tasks/route";
import * as task from "@/app/api/tasks/[id]/route";
import { addDays } from "@/lib/engine";
import { today } from "@/lib/server/util";
import type { DealDetail, RoadmapTask } from "@/lib/types";
import { Client, uniqueEmail } from "./helpers";

const a = new Client();
const b = new Client();
let dealId = "";

async function tasks(): Promise<RoadmapTask[]> {
  const d: DealDetail = (await a.call(deal.GET, "GET", `/api/deals/${dealId}`, { params: { id: dealId } })).json;
  return d.tasks;
}

async function addOwn(title: string, dueDate: string | null = addDays(today(), 5)): Promise<RoadmapTask> {
  const r = await a.call(tasksRoute.POST, "POST", `/api/deals/${dealId}/tasks`, { params: { id: dealId }, body: { title, dueDate } });
  expect(r.status).toBe(201);
  return r.json.task;
}

const patch = (c: Client, id: string, body: unknown) => c.call(task.PATCH, "PATCH", `/api/tasks/${id}`, { params: { id }, body });
const del = (c: Client, id: string) => c.call(task.DELETE, "DELETE", `/api/tasks/${id}`, { params: { id } });

beforeAll(async () => {
  await a.call(register.POST, "POST", "/api/auth/register", { body: { email: uniqueEmail("te-a"), password: "secret123", name: "A", orgName: "Edit A" } });
  await b.call(register.POST, "POST", "/api/auth/register", { body: { email: uniqueEmail("te-b"), password: "secret123", name: "B", orgName: "Edit B" } });
  const d = await a.call(demo.POST, "POST", "/api/deals/demo", { body: { kind: "roadmap" } });
  expect(d.status).toBe(201);
  dealId = d.json.deal.id;
});

describe("editing roadmap tasks", () => {
  it("the user's own task: new title, date and responsible are saved", async () => {
    const own = await addOwn("Позвонить экспедитору");
    const due = addDays(today(), 7);
    const r = await patch(a, own.id, { title: "  Позвонить в банк  ", dueDate: due, responsible: "accountant" });
    expect(r.status).toBe(200);
    expect(r.json.task).toMatchObject({ title: "Позвонить в банк", dueDate: due, responsible: "accountant", source: "user" });
    const saved = (await tasks()).find((t) => t.id === own.id)!;
    expect(saved).toMatchObject({ title: "Позвонить в банк", dueDate: due });
    // the date can be removed
    const cleared = await patch(a, own.id, { dueDate: null });
    expect(cleared.status).toBe(200);
    expect(cleared.json.task.dueDate).toBeNull();
  });

  it("an LC task: status and responsible change, title and date are refused with engine_task", async () => {
    const ship = (await tasks()).find((t) => t.kind === "shipment" && t.source !== "user")!;
    expect(ship).toBeTruthy();
    for (const body of [{ title: "Отгрузка когда-нибудь" }, { dueDate: addDays(today(), 60) }]) {
      const r = await patch(a, ship.id, body);
      expect(r.status, JSON.stringify(body)).toBe(409);
      expect(r.json.error.code).toBe("engine_task");
    }
    const after = (await tasks()).find((t) => t.id === ship.id)!;
    expect(after.title).toBe(ship.title);
    expect(after.dueDate).toBe(ship.dueDate);

    const ok = await patch(a, ship.id, { status: "in_progress", responsible: "logistics" });
    expect(ok.status).toBe(200);
    expect(ok.json.task).toMatchObject({ status: "in_progress", responsible: "logistics" });
  });

  it("bad input is a 400: an impossible date, an empty title", async () => {
    const own = await addOwn("Проверка ввода");
    expect((await patch(a, own.id, { dueDate: "2026-02-30" })).status).toBe(400);
    expect((await patch(a, own.id, { title: "   " })).status).toBe(400);
  });

  it("another company's task is not found — neither edited nor deleted", async () => {
    const own = await addOwn("Чужим не видно");
    expect((await patch(b, own.id, { title: "взлом" })).status).toBe(404);
    expect((await del(b, own.id)).status).toBe(404);
    expect((await tasks()).find((t) => t.id === own.id)?.title).toBe("Чужим не видно");
  });
});

describe("deleting roadmap tasks", () => {
  it("the user's own task is deleted and gone from the deal; deleting again is a 404", async () => {
    const own = await addOwn("Удалить меня");
    const r = await del(a, own.id);
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ ok: true, id: own.id });
    expect((await tasks()).some((t) => t.id === own.id)).toBe(false);
    expect((await del(a, own.id)).status).toBe(404);
  });

  it("an LC task stays: 409 engine_task", async () => {
    const expiry = (await tasks()).find((t) => t.kind === "expiry")!;
    const r = await del(a, expiry.id);
    expect(r.status).toBe(409);
    expect(r.json.error.code).toBe("engine_task");
    expect((await tasks()).some((t) => t.id === expiry.id)).toBe(true);
  });
});
