/** AI-1: the draft pre-check and attach agree on which document the draft replaces. */
import { beforeAll, describe, expect, it } from "vitest";
import * as login from "@/app/api/auth/login/route";
import * as demo from "@/app/api/deals/demo/route";
import * as deal from "@/app/api/deals/[id]/route";
import * as drafts from "@/app/api/deals/[id]/drafts/route";
import * as attach from "@/app/api/drafts/[id]/attach/route";
import { pickReplaced } from "@/lib/server/services/drafts";
import type { DealDetail } from "@/lib/types";
import { Client } from "./helpers";

const c = new Client();
let dealId = "";

beforeAll(async () => {
  const r = await c.call(login.POST, "POST", "/api/auth/login", { body: { email: "demo@aniq.uz", password: "demo12345" } });
  expect(r.status).toBe(200);
  const d = await c.call(demo.POST, "POST", "/api/deals/demo", { body: { kind: "check", fresh: true } });
  expect(d.status).toBe(201);
  dealId = d.json.deal.id;
});

describe("pickReplaced", () => {
  const docs = [
    { docType: "PACKING_LIST" as const, label: "PL-01", documentKey: "a" },
    { docType: "PACKING_LIST" as const, label: "PL-07", documentKey: "b" },
    { docType: "INVOICE" as const, label: "INV-045", documentKey: "c" },
  ];
  it("prefers the same number, else the first document of the type, else none", () => {
    expect(pickReplaced(docs, "PACKING_LIST", "pl-07")?.documentKey).toBe("b");
    expect(pickReplaced(docs, "PACKING_LIST", "PL-02")?.documentKey).toBe("a");
    expect(pickReplaced(docs, "CMR", "CMR-1")).toBeNull();
  });
});

describe("draft with a new number replaces the current packing list", () => {
  it("pre-check and attach describe the same deal", async () => {
    const r = await c.call(drafts.POST, "POST", `/api/deals/${dealId}/drafts`, {
      params: { id: dealId },
      body: { docType: "PACKING_LIST", input: { docNumber: "PL-02", docDate: "2026-11-20", invoiceNumber: "INV-045", packages: [{ cartons: 1000, pcsPerCarton: 99, netWeightKg: 20000, grossWeightKg: 21000 }] } },
    });
    expect(r.status).toBe(201);
    const id = r.json.draft.id;
    // the pre-check substituted PL-01 → the draft is numbered as its next version
    expect((r.json.draft.warnings as string[]).some((w) => /PL-02 v2/.test(w))).toBe(true);

    const a = await c.call(attach.POST, "POST", `/api/drafts/${id}/attach`, { params: { id } });
    expect(a.status).toBe(201);
    expect(a.json.document.label).toBe("PL-02");
    expect(a.json.document.version).toBe(2);

    const d = await c.call<DealDetail>(deal.GET, "GET", `/api/deals/${dealId}`, { params: { id: dealId } });
    const pls = d.json.documents.filter((x) => x.docType === "PACKING_LIST");
    expect(pls.filter((x) => !x.superseded).map((x) => x.label)).toEqual(["PL-02"]);
    expect(pls.find((x) => x.label === "PL-01")?.superseded).toBe(true);
  });
});
