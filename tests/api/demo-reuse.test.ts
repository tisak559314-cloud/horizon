import { beforeAll, describe, expect, it } from "vitest";
import * as register from "@/app/api/auth/register/route";
import * as demo from "@/app/api/deals/demo/route";
import * as deals from "@/app/api/deals/route";
import * as deal from "@/app/api/deals/[id]/route";
import * as docs from "@/app/api/deals/[id]/documents/route";
import { waitForIdle } from "@/lib/server/jobs";
import { Client, fileForm, uniqueEmail } from "./helpers";

const c = new Client();

beforeAll(async () => {
  await c.call(register.POST, "POST", "/api/auth/register", { body: { email: uniqueEmail("demo"), password: "secret123", name: "Demo", orgName: "Demo Reuse LLC" } });
});

const count = async () => ((await c.call(deals.GET, "GET", "/api/deals")).json.deals as unknown[]).length;

describe("POST /api/deals/demo reuses the untouched demo deal", () => {
  it("second click returns the same check demo (200), no copy", async () => {
    const a = await c.call(demo.POST, "POST", "/api/deals/demo", { body: { kind: "check" } });
    expect(a.status).toBe(201);
    const b = await c.call(demo.POST, "POST", "/api/deals/demo", { body: { kind: "check" } });
    expect(b.status).toBe(200);
    expect(b.json.deal.id).toBe(a.json.deal.id);
    expect(await count()).toBe(1);
  });

  it("each kind has its own demo deal", async () => {
    const r1 = await c.call(demo.POST, "POST", "/api/deals/demo", { body: { kind: "roadmap" } });
    const r2 = await c.call(demo.POST, "POST", "/api/deals/demo", { body: { kind: "roadmap" } });
    expect(r1.status).toBe(201);
    expect(r2.json.deal.id).toBe(r1.json.deal.id);
    expect(r2.json.deal.mode).toBe("roadmap");
    expect(await count()).toBe(2);
  });

  it("fresh: true forces a new copy", async () => {
    const before = await c.call(demo.POST, "POST", "/api/deals/demo", { body: { kind: "check" } });
    const f = await c.call(demo.POST, "POST", "/api/deals/demo", { body: { kind: "check", fresh: true } });
    expect(f.status).toBe(201);
    expect(f.json.deal.id).not.toBe(before.json.deal.id);
    expect(await count()).toBe(3);
  });

  it("a deleted demo is not reused", async () => {
    const cur = await c.call(demo.POST, "POST", "/api/deals/demo", { body: { kind: "roadmap" } });
    const id = cur.json.deal.id as string;
    expect((await c.call(deal.DELETE, "DELETE", `/api/deals/${id}`, { params: { id } })).status).toBe(200);
    const next = await c.call(demo.POST, "POST", "/api/deals/demo", { body: { kind: "roadmap" } });
    expect(next.status).toBe(201);
    expect(next.json.deal.id).not.toBe(id);
  });

  it("a demo the user worked in (uploaded a document) is left alone; the next click seeds a clean one", async () => {
    const u = new Client();
    await u.call(register.POST, "POST", "/api/auth/register", { body: { email: uniqueEmail("demo2"), password: "secret123", name: "Demo 2", orgName: "Demo Two LLC" } });
    const cur = await u.call(demo.POST, "POST", "/api/deals/demo", { body: { kind: "check" } });
    const id = cur.json.deal.id as string;
    const up = await u.call(docs.POST, "POST", `/api/deals/${id}/documents`, { params: { id }, form: fileForm("PACKING LIST PL-01 v2", "PL-01_v2.txt", { docType: "PACKING_LIST" }, "text/plain") });
    expect(up.status).toBe(201);
    await waitForIdle();
    const next = await u.call(demo.POST, "POST", "/api/deals/demo", { body: { kind: "check" } });
    expect(next.status).toBe(201);
    expect(next.json.deal.id).not.toBe(id);
  });
});
