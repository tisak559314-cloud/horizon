import { beforeAll, describe, expect, it } from "vitest";
import * as register from "@/app/api/auth/register/route";
import * as deals from "@/app/api/deals/route";
import * as deal from "@/app/api/deals/[id]/route";
import * as docs from "@/app/api/deals/[id]/documents/route";
import * as roadmap from "@/app/api/deals/[id]/roadmap/route";
import * as docRoute from "@/app/api/documents/[versionId]/route";
import { waitForIdle } from "@/lib/server/jobs";
import { foldLine } from "@/lib/server/services/ics";
import type { DealDetail } from "@/lib/types";
import { Client, fileForm, uniqueEmail } from "./helpers";

const c = new Client();
let dealId = "";

beforeAll(async () => {
  await c.call(register.POST, "POST", "/api/auth/register", { body: { email: uniqueEmail("up"), password: "secret123", name: "U", orgName: "Upload LLC" } });
  const d = await c.call(deals.POST, "POST", "/api/deals", { body: { mode: "check" } });
  dealId = d.json.deal.id;
});

describe("upload validation (spec p.15 step 1)", () => {
  it("rejects unsupported, encrypted and corrupt files with clear codes", async () => {
    const exe = await c.call(docs.POST, "POST", `/api/deals/${dealId}/documents`, { params: { id: dealId }, form: fileForm(Buffer.from([0x4d, 0x5a, 0, 1, 2]), "x.exe") });
    expect(exe.status).toBe(415);
    expect(exe.json.error.code).toBe("unsupported_type");

    const enc = Buffer.from("%PDF-1.7\n1 0 obj<<>>endobj\ntrailer<</Root 1 0 R /Encrypt 5 0 R>>\n%%EOF\n", "latin1");
    const e = await c.call(docs.POST, "POST", `/api/deals/${dealId}/documents`, { params: { id: dealId }, form: fileForm(enc, "locked.pdf") });
    expect(e.status).toBe(422);
    expect(e.json.error.code).toBe("encrypted_pdf");

    const broken = Buffer.from("%PDF-1.7\n1 0 obj<<>>endobj\n", "latin1");
    const b = await c.call(docs.POST, "POST", `/api/deals/${dealId}/documents`, { params: { id: dealId }, form: fileForm(broken, "broken.pdf") });
    expect(b.status).toBe(422);
    expect(b.json.error.code).toBe("corrupt_file");

    const none = await c.call(docs.POST, "POST", `/api/deals/${dealId}/documents`, { params: { id: dealId }, form: new FormData() });
    expect(none.status).toBe(400);

    const roadmapNoLc = await c.call(roadmap.POST, "POST", `/api/deals/${dealId}/roadmap`, { params: { id: dealId } });
    expect(roadmapNoLc.status).toBe(409);
  });

  it("accepts a text document, processes it in the background, and deletes it", async () => {
    const up = await c.call(docs.POST, "POST", `/api/deals/${dealId}/documents`, {
      params: { id: dealId },
      form: fileForm("COMMERCIAL INVOICE\nInvoice No.: INV-777\nDate: 2026-11-18\n", "inv-777.txt", { docType: "INVOICE" }, "text/plain"),
    });
    expect(up.status).toBe(201);
    await waitForIdle();
    const d: DealDetail = (await c.call(deal.GET, "GET", `/api/deals/${dealId}`, { params: { id: dealId } })).json;
    const doc = d.documents.find((x) => x.id === up.json.document.id)!;
    expect(["ready", "error"]).toContain(doc.status);
    expect(doc.sha256).toMatch(/^[a-f0-9]{64}$/);
    const del = await c.call(docRoute.DELETE, "DELETE", `/api/documents/${doc.id}`, { params: { versionId: doc.id } });
    expect(del.status).toBe(200);
    const gone = await c.call(docRoute.GET, "GET", `/api/documents/${doc.id}`, { params: { versionId: doc.id } });
    expect(gone.status).toBe(404);
  });

  it("ICS folding keeps lines ≤ 75 octets", () => {
    const long = "SUMMARY:" + "Последняя дата отгрузки ".repeat(10);
    const folded = foldLine(long);
    for (const l of folded.split("\r\n")) expect(new TextEncoder().encode(l).length).toBeLessThanOrEqual(75);
    expect(folded.split("\r\n").slice(1).every((l) => l.startsWith(" "))).toBe(true);
  });
});
