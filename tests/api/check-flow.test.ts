import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import * as login from "@/app/api/auth/login/route";
import * as demo from "@/app/api/deals/demo/route";
import * as deals from "@/app/api/deals/route";
import * as deal from "@/app/api/deals/[id]/route";
import * as docs from "@/app/api/deals/[id]/documents/route";
import * as checks from "@/app/api/deals/[id]/checks/route";
import * as runs from "@/app/api/deals/[id]/runs/route";
import * as fees from "@/app/api/deals/[id]/fees/route";
import * as drafts from "@/app/api/deals/[id]/drafts/route";
import * as ics from "@/app/api/deals/[id]/calendar.ics/route";
import * as chat from "@/app/api/deals/[id]/chat/route";
import * as run from "@/app/api/runs/[id]/route";
import * as docRoute from "@/app/api/documents/[versionId]/route";
import * as fileRoute from "@/app/api/documents/[versionId]/file/route";
import * as fact from "@/app/api/facts/[id]/route";
import * as draft from "@/app/api/drafts/[id]/route";
import * as attach from "@/app/api/drafts/[id]/attach/route";
import { waitForIdle } from "@/lib/server/jobs";
import type { CheckRun, DealDetail, DocumentVersion, Finding } from "@/lib/types";
import { Client, fileForm } from "./helpers";

const c = new Client();
let dealId = "";

const openRule10 = (f: Finding) => f.ruleCode === "10" && f.status === "discrepancy";

async function detail(): Promise<DealDetail> {
  const r = await c.call<DealDetail>(deal.GET, "GET", `/api/deals/${dealId}`, { params: { id: dealId } });
  expect(r.status).toBe(200);
  return r.json;
}

beforeAll(async () => {
  const r = await c.call(login.POST, "POST", "/api/auth/login", { body: { email: "demo@aniq.uz", password: "demo12345" } });
  expect(r.status).toBe(200);
  const d = await c.call(demo.POST, "POST", "/api/deals/demo", { body: { kind: "check" } });
  expect(d.status).toBe(201);
  dealId = d.json.deal.id;
});

describe("check flow (LC-2026-001, PL v1 with 99 PCS/CTN)", () => {
  it("demo deal has LC, 4 documents and an initial run with the rule 10 discrepancy", async () => {
    const d = await detail();
    expect(d.deal.lcNumber).toBe("LC-2026-001");
    expect(d.lc?.confirmed).toBe(true);
    expect(d.effectiveTerms?.lcNumber).toBe("LC-2026-001");
    const types = d.documents.filter((x) => !x.superseded).map((x) => x.docType).sort();
    expect(types).toEqual(["CERT_ORIGIN", "CMR", "INVOICE", "LC", "PACKING_LIST"]);
    expect(d.latestRun?.status).toBe("done");
    expect(d.latestRun?.result?.findings.some(openRule10)).toBe(true);
    expect(d.latestRun?.aiSummary?.headline).toBeTruthy();
    expect(d.tasks.length).toBeGreaterThan(0);
    expect(d.deadlines).not.toBeNull();

    const list = await c.call(deals.GET, "GET", "/api/deals");
    const s = list.json.deals.find((x: { id: string }) => x.id === dealId);
    expect(s.openFindings).toBeGreaterThan(0);
    expect(s.documentsCount).toBe(4);
  });

  it("fees: one discrepant document (spec test 13)", async () => {
    const r = await c.call(fees.GET, "GET", `/api/deals/${dealId}/fees`, { params: { id: dealId } });
    expect(r.status).toBe(200);
    expect(r.json.discrepantDocuments).toBe(1);
    expect(Array.isArray(r.json.estimates)).toBe(true);
    expect(r.json.estimates.length).toBeGreaterThan(0);
  });

  it("file download serves original bytes for the owner", async () => {
    const d = await detail();
    const pl = d.documents.find((x) => x.docType === "PACKING_LIST")!;
    const r = await c.call(fileRoute.GET, "GET", `/api/documents/${pl.id}/file`, { params: { versionId: pl.id } });
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toContain(pl.mimeType);
  });

  it("fact PATCH records history and marks runs stale", async () => {
    const d = await detail();
    const inv = d.documents.find((x) => x.docType === "INVOICE" && !x.superseded)!;
    const doc = await c.call(docRoute.GET, "GET", `/api/documents/${inv.id}`, { params: { versionId: inv.id } });
    expect(doc.status).toBe(200);
    const f = doc.json.facts.find((x: { field: string }) => x.field === "doc_number") ?? doc.json.facts[0];
    const p = await c.call(fact.PATCH, "PATCH", `/api/facts/${f.id}`, { params: { id: f.id }, body: { value: f.value, status: "confirmed", note: "проверено по оригиналу" } });
    expect(p.status).toBe(200);
    expect(p.json.fact.status).toBe("confirmed");
    expect(p.json.history.length).toBe(1);
    expect(p.json.history[0].reason).toBe("проверено по оригиналу");
    const after = await detail();
    expect(after.latestRun?.stale).toBe(true);
    const doc2 = await c.call(docRoute.GET, "GET", `/api/documents/${inv.id}`, { params: { versionId: inv.id } });
    expect(doc2.json.history.length).toBe(1);
  });

  it("PL v2 upload → v2, v1 superseded → re-run closes the rule 10 finding (spec test 10)", async () => {
    const before = await detail();
    const v1 = before.documents.find((x) => x.docType === "PACKING_LIST" && !x.superseded)!;
    const sample = path.join(process.cwd(), "samples", "PL-01_v2.pdf");
    const form = fs.existsSync(sample)
      ? fileForm(fs.readFileSync(sample), "PL-01_v2.pdf", { docType: "PACKING_LIST" }, "application/pdf")
      : fileForm("PACKING LIST No. PL-01\n1000 CTN x 100 PCS/CTN = 100000 PCS\n", "PL-01_v2.txt", { docType: "PACKING_LIST" }, "text/plain");
    const up = await c.call(docs.POST, "POST", `/api/deals/${dealId}/documents`, { params: { id: dealId }, form });
    expect(up.status).toBe(201);
    expect(up.json.document.status).toBe("processing");
    await waitForIdle();

    const d = await detail();
    const v2 = d.documents.find((x) => x.id === up.json.document.id) as DocumentVersion;
    expect(v2.status, v2.statusMessage ?? "").toBe("ready");
    expect(v2.label).toBe("PL-01");
    expect(v2.version).toBe(2);
    expect(v2.documentKey).toBe(v1.documentKey);
    expect(v2.previousVersionId).toBe(v1.id);
    expect(d.documents.find((x) => x.id === v1.id)!.superseded).toBe(true);
    expect(d.latestRun?.stale).toBe(true);

    const r = await c.call<{ run: CheckRun }>(checks.POST, "POST", `/api/deals/${dealId}/checks`, { params: { id: dealId } });
    expect(r.status).toBe(201);
    expect(r.json.run.inputVersionIds).toContain(v2.id);
    expect(r.json.run.inputVersionIds).not.toContain(v1.id);
    expect(r.json.run.result!.findings.some(openRule10)).toBe(false);

    const g = await c.call(run.GET, "GET", `/api/runs/${r.json.run.id}`, { params: { id: r.json.run.id } });
    expect(g.status).toBe(200);
    expect(g.json.previousRunId).toBeTruthy();
    expect(g.json.diff.closed.some((f: Finding) => f.ruleCode === "10")).toBe(true);

    const list = await c.call(runs.GET, "GET", `/api/deals/${dealId}/runs`, { params: { id: dealId } });
    expect(list.json.runs[0].id).toBe(r.json.run.id);
    expect(list.json.runs[0].stale).toBe(false);
    expect(list.json.runs.slice(1).every((x: CheckRun) => x.stale)).toBe(true);
  });

  it("idempotency: same key twice → same run, one run (spec test 12)", async () => {
    const created = await c.call(deals.POST, "POST", "/api/deals", { body: { mode: "check" } });
    expect(created.status).toBe(201);
    const id = created.json.deal.id;
    const key = "test-key-" + Date.now();
    const a = await c.call(checks.POST, "POST", `/api/deals/${id}/checks`, { params: { id }, headers: { "Idempotency-Key": key } });
    const b = await c.call(checks.POST, "POST", `/api/deals/${id}/checks`, { params: { id }, headers: { "Idempotency-Key": key } });
    expect(a.status).toBe(201);
    expect(b.status).toBe(200);
    expect(b.json.run.id).toBe(a.json.run.id);
    const list = await c.call(runs.GET, "GET", `/api/deals/${id}/runs`, { params: { id } });
    expect(list.json.runs.length).toBe(1);
  });

  it("drafts: create (pre-checked) and attach as a generated document version", async () => {
    const r = await c.call(drafts.POST, "POST", `/api/deals/${dealId}/drafts`, {
      params: { id: dealId },
      body: { docType: "PACKING_LIST", input: { docNumber: "PL-01", docDate: "2026-11-20", invoiceNumber: "INV-045", packages: [{ cartons: 1000, pcsPerCarton: 100, netWeightKg: 20000, grossWeightKg: 21000 }] } },
    });
    expect(r.status).toBe(201);
    expect(r.json.draft.id).toBeTruthy();
    expect(Array.isArray(r.json.draft.warnings)).toBe(true);
    const id = r.json.draft.id;
    const g = await c.call(draft.GET, "GET", `/api/drafts/${id}`, { params: { id } });
    expect(g.json.draft.docType).toBe("PACKING_LIST");

    const a = await c.call(attach.POST, "POST", `/api/drafts/${id}/attach`, { params: { id } });
    expect(a.status).toBe(201);
    expect(a.json.document.source).toBe("generated");
    expect(a.json.document.mimeType).toBe("text/html");
    expect(a.json.document.status).toBe("ready");
    const again = await c.call(attach.POST, "POST", `/api/drafts/${id}/attach`, { params: { id } });
    expect(again.json.document.id).toBe(a.json.document.id);

    const doc = await c.call(docRoute.GET, "GET", `/api/documents/${a.json.document.id}`, { params: { versionId: a.json.document.id } });
    expect(doc.json.facts.length).toBeGreaterThan(0);
    const d = await detail();
    expect(d.drafts.find((x) => x.id === id)?.attachedDocumentVersionId).toBe(a.json.document.id);
    // generated PL carries the same label → it becomes the current PL version
    if (a.json.document.label === "PL-01") {
      expect(d.documents.filter((x) => x.docType === "PACKING_LIST" && !x.superseded).length).toBe(1);
    }
  });

  it("calendar.ics is RFC 5545 with alarms", async () => {
    const r = await c.call(ics.GET, "GET", `/api/deals/${dealId}/calendar.ics`, { params: { id: dealId } });
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toContain("text/calendar");
    expect(r.text.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(r.text).toContain("BEGIN:VEVENT");
    expect(r.text).toContain("DTSTART;VALUE=DATE:");
    expect(r.text).toContain("TRIGGER:-P10D");
    expect(r.text).toContain("BEGIN:VALARM");
    for (const line of r.text.split("\r\n")) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
  });

  it("chat streams plain text", async () => {
    const r = await c.call(chat.POST, "POST", `/api/deals/${dealId}/chat`, { params: { id: dealId }, body: { messages: [{ role: "user", content: "Что с упаковочным листом?" }] } });
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toContain("text/plain");
    expect(r.text.length).toBeGreaterThan(0);
  });
});
