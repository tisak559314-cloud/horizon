import { beforeAll, describe, expect, it } from "vitest";
import * as register from "@/app/api/auth/register/route";
import * as demo from "@/app/api/deals/demo/route";
import * as deals from "@/app/api/deals/route";
import * as deal from "@/app/api/deals/[id]/route";
import * as checks from "@/app/api/deals/[id]/checks/route";
import * as ics from "@/app/api/deals/[id]/calendar.ics/route";
import * as docRoute from "@/app/api/documents/[versionId]/route";
import * as fileRoute from "@/app/api/documents/[versionId]/file/route";
import * as fact from "@/app/api/facts/[id]/route";
import * as run from "@/app/api/runs/[id]/route";
import type { DealDetail } from "@/lib/types";
import { Client, uniqueEmail } from "./helpers";

const a = new Client();
const b = new Client();
let detail: DealDetail;

beforeAll(async () => {
  for (const [c, org] of [[a, "Org A"], [b, "Org B"]] as const) {
    const r = await c.call(register.POST, "POST", "/api/auth/register", { body: { email: uniqueEmail(org.replace(" ", "")), password: "secret123", name: org, orgName: org } });
    expect(r.status).toBe(201);
  }
  const d = await a.call(demo.POST, "POST", "/api/deals/demo", { body: { kind: "check" } });
  const id = d.json.deal.id;
  detail = (await a.call(deal.GET, "GET", `/api/deals/${id}`, { params: { id } })).json;
});

describe("tenant isolation (spec test 11)", () => {
  it("other org gets 404 for deal, documents, file, facts, runs — no names leaked", async () => {
    const id = detail.deal.id;
    expect((await b.call(deal.GET, "GET", `/api/deals/${id}`, { params: { id } })).status).toBe(404);
    expect((await b.call(deal.PATCH, "PATCH", `/api/deals/${id}`, { params: { id }, body: { title: "x" } })).status).toBe(404);
    expect((await b.call(checks.POST, "POST", `/api/deals/${id}/checks`, { params: { id } })).status).toBe(404);
    expect((await b.call(ics.GET, "GET", `/api/deals/${id}/calendar.ics`, { params: { id } })).status).toBe(404);
    const list = await b.call(deals.GET, "GET", "/api/deals");
    expect(list.json.deals.length).toBe(0);

    for (const doc of detail.documents) {
      const meta = await b.call(docRoute.GET, "GET", `/api/documents/${doc.id}`, { params: { versionId: doc.id } });
      expect(meta.status).toBe(404);
      expect(meta.text).not.toContain(doc.filename);
      expect(meta.text).not.toContain(doc.label);
      const file = await b.call(fileRoute.GET, "GET", `/api/documents/${doc.id}/file`, { params: { versionId: doc.id } });
      expect(file.status).toBe(404);
      expect(file.text).not.toContain(doc.filename);
      expect(file.headers.get("content-disposition")).toBeNull();
      const del = await b.call(docRoute.DELETE, "DELETE", `/api/documents/${doc.id}`, { params: { versionId: doc.id } });
      expect(del.status).toBe(404);
    }

    const pl = detail.documents.find((x) => x.docType === "PACKING_LIST")!;
    const facts = (await a.call(docRoute.GET, "GET", `/api/documents/${pl.id}`, { params: { versionId: pl.id } })).json.facts;
    const p = await b.call(fact.PATCH, "PATCH", `/api/facts/${facts[0].id}`, { params: { id: facts[0].id }, body: { value: 1 } });
    expect(p.status).toBe(404);

    const runId = detail.latestRun!.id;
    expect((await b.call(run.GET, "GET", `/api/runs/${runId}`, { params: { id: runId } })).status).toBe(404);

    // owner still has access
    expect((await a.call(fileRoute.GET, "GET", `/api/documents/${pl.id}/file`, { params: { versionId: pl.id } })).status).toBe(200);
    // unauthenticated → 401
    expect((await new Client().call(fileRoute.GET, "GET", `/api/documents/${pl.id}/file`, { params: { versionId: pl.id } })).status).toBe(401);
  });
});
