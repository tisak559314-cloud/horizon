import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import * as register from "@/app/api/auth/register/route";
import * as demo from "@/app/api/deals/demo/route";
import * as deal from "@/app/api/deals/[id]/route";
import * as docs from "@/app/api/deals/[id]/documents/route";
import * as lcRoute from "@/app/api/deals/[id]/lc/route";
import * as amendments from "@/app/api/deals/[id]/amendments/route";
import * as amendment from "@/app/api/amendments/[id]/route";
import * as checks from "@/app/api/deals/[id]/checks/route";
import { waitForIdle } from "@/lib/server/jobs";
import type { DealDetail } from "@/lib/types";
import { Client, fileForm, uniqueEmail } from "./helpers";

const c = new Client();
let dealId = "";
const get = async (): Promise<DealDetail> => (await c.call(deal.GET, "GET", `/api/deals/${dealId}`, { params: { id: dealId } })).json;

beforeAll(async () => {
  await c.call(register.POST, "POST", "/api/auth/register", { body: { email: uniqueEmail("lc"), password: "secret123", name: "L", orgName: "LC LLC" } });
  dealId = (await c.call(demo.POST, "POST", "/api/deals/demo", { body: { kind: "check" } })).json.deal.id;
});

describe("LC edits and amendments", () => {
  it("PUT /lc creates a new LC version and marks runs stale", async () => {
    const before = await get();
    const terms = { ...before.lc!.terms, presentationPeriodDays: 15 };
    const r = await c.call(lcRoute.PUT, "PUT", `/api/deals/${dealId}/lc`, { params: { id: dealId }, body: { terms, confirmed: true } });
    expect(r.status).toBe(200);
    expect(r.json.lc.id).not.toBe(before.lc!.id);
    expect(r.json.lc.confirmed).toBe(true);
    expect(r.json.lc.terms.presentationPeriodDays).toBe(15);
    const after = await get();
    expect(after.lc!.id).toBe(r.json.lc.id);
    expect(after.latestRun!.stale).toBe(true);
    const bad = await c.call(lcRoute.PUT, "PUT", `/api/deals/${dealId}/lc`, { params: { id: dealId }, body: { terms: { ...terms, expiryDate: "04.12.2026" } } });
    expect(bad.status).toBe(400);
  });

  it("manual amendment: pending until accepted; status change marks runs stale", async () => {
    const r = await c.call(amendments.POST, "POST", `/api/deals/${dealId}/amendments`, {
      params: { id: dealId },
      body: { text: "Latest shipment date extended to 2026-11-25", date: "2026-11-15", changes: { latestShipmentDate: "2026-11-25" } },
    });
    expect(r.status).toBe(201);
    expect(r.json.amendment.status).toBe("pending");
    const run1 = await c.call(checks.POST, "POST", `/api/deals/${dealId}/checks`, { params: { id: dealId } });
    expect(run1.json.run.stale).toBe(false);
    const d1 = await get();
    expect(d1.effectiveTerms!.latestShipmentDate).toBe(d1.lc!.terms.latestShipmentDate);

    const p = await c.call(amendment.PATCH, "PATCH", `/api/amendments/${r.json.amendment.id}`, { params: { id: r.json.amendment.id }, body: { status: "accepted" } });
    expect(p.status).toBe(200);
    expect(p.json.amendment.status).toBe("accepted");
    const d2 = await get();
    expect(d2.effectiveTerms!.latestShipmentDate).toBe("2026-11-25");
    expect(d2.latestRun!.stale).toBe(true);
  });

  it("uploaded MT707 becomes a pending amendment", async () => {
    const sample = path.join(process.cwd(), "samples", "LC-2026-001-AMD1.pdf");
    if (!fs.existsSync(sample)) return;
    const up = await c.call(docs.POST, "POST", `/api/deals/${dealId}/documents`, {
      params: { id: dealId },
      form: fileForm(fs.readFileSync(sample), "LC-2026-001-AMD1.pdf", {}, "application/pdf"),
    });
    expect(up.status).toBe(201);
    await waitForIdle();
    const d = await get();
    const doc = d.documents.find((x) => x.id === up.json.document.id)!;
    expect(doc.status, doc.statusMessage ?? "").toBe("ready");
    expect(doc.docType).toBe("LC_AMENDMENT");
    const am = d.amendments.find((a) => a.documentVersionId === doc.id);
    expect(am?.status).toBe("pending");
  });
});
