/**
 * Exercises the real Claude code path against a LOCAL fake Messages API (127.0.0.1) — no internet, no real key.
 * Verifies request shape (model, effort, fallbacks, PDF document block before text, no thinking/temperature)
 * and that refusals / API errors fall back to the text layer with a warning.
 */
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { aiStatus, buildDraft, chatStream, extractAmendment, extractDocumentFacts, extractLcTerms, summarizeFindings, type FileInput } from "@/lib/ai";
import { referenceTerms } from "@/lib/fixtures/lc2026001";
import { resetClient } from "@/lib/ai/client";
import type { CheckResult } from "@/lib/types";

const SAMPLES = path.resolve(__dirname, "../../../../samples");
const load = (name: string): FileInput => ({ buffer: fs.readFileSync(path.join(SAMPLES, name)), mimeType: "application/pdf", filename: name });

type Handler = (body: Record<string, unknown>, headers: http.IncomingHttpHeaders, res: http.ServerResponse) => void;
let handler: Handler;
const requests: Array<{ body: Record<string, unknown>; headers: http.IncomingHttpHeaders }> = [];
let server: http.Server;
const saved = { ...process.env };

function message(text: string, stop: string = "end_turn") {
  return {
    id: "msg_test",
    type: "message",
    role: "assistant",
    model: "claude-opus-5-5",
    content: stop === "refusal" ? [] : [{ type: "text", text }],
    stop_reason: stop,
    stop_sequence: null,
    stop_details: stop === "refusal" ? { type: "refusal", category: null, explanation: null } : null,
    usage: { input_tokens: 10, output_tokens: 10 },
  };
}
const json = (res: http.ServerResponse, status: number, payload: unknown) => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(payload));
};

beforeAll(async () => {
  server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const body = JSON.parse(raw || "{}");
      requests.push({ body, headers: req.headers });
      handler(body, req.headers, res);
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as AddressInfo).port;
  process.env.AI_MODE = "live";
  process.env.ANTHROPIC_API_KEY = "test-key-not-real";
  process.env.ANIQ_ANTHROPIC_BASE_URL = `http://127.0.0.1:${port}`;
  delete process.env.ANTHROPIC_MODEL;
  resetClient();
});

afterAll(async () => {
  process.env = saved;
  resetClient();
  await new Promise((r) => server.close(r));
});

beforeEach(() => {
  requests.length = 0;
});

/** LC as the model returns it: sentinels ("" / -1 / "none" / "not_stated") instead of null (no union-typed params). */
const LC_AI = {
  lcNumber: "LC-2026-001", formOfCredit: "IRREVOCABLE", issueDate: "2026-11-02", applicableRules: "UCP LATEST VERSION",
  issuingBank: "Berliner Handelsbank AG, Berlin", advisingBank: "KDB Bank Uzbekistan, Tashkent", nominatedBank: "KDB Bank Uzbekistan, Tashkent",
  exporterBankRole: "nominated",
  applicant: { name: "Berlin Fashion GmbH", address: "Friedrichstrasse 100, 10117 Berlin, Germany", country: "Germany" },
  beneficiary: { name: "Azam Textile LLC", address: "12 Bunyodkor Avenue, Chilanzar, Tashkent, Uzbekistan", country: "Uzbekistan" },
  currency: "USD", amount: 500000, amountQualifier: "none", amountTolerancePct: { plus: -1, minus: -1 }, goodsDescription: "100% COTTON T-SHIRTS",
  quantity: 100000, quantityUnit: "PCS", quantityQualifier: "exact", quantityTolerancePct: { plus: -1, minus: -1 }, unitPrice: 5, incoterms: "DAP BERLIN",
  partialShipments: "prohibited", transhipment: "prohibited", transportMode: "road", placeOfReceipt: "TASHKENT, UZBEKISTAN",
  portOfLoading: "", portOfDischarge: "", placeOfDelivery: "BERLIN, GERMANY", latestShipmentDate: "2026-11-20",
  presentationPeriodDays: 10, expiryDate: "2026-12-04", expiryPlace: "TASHKENT", paymentTerms: "sight", deferredDays: -1,
  previouslyDrawnAmount: -1,
  requiredDocuments: [
    { docType: "INVOICE", description: "SIGNED COMMERCIAL INVOICE IN 3 ORIGINALS INDICATING LC NUMBER LC-2026-001.", originals: 3, copies: -1, issuer: "", mustReference: ["lc_number"], mustBeSigned: "yes", page: 2 },
    { docType: "OTHER", description: "PACKING LIST IN 2 ORIGINALS.", originals: 2, copies: -1, issuer: "", mustReference: [], mustBeSigned: "not_stated", page: 2 },
  ],
  additionalConditions: [],
  charges: "",
  evidence: [{ field: "latestShipmentDate", quote: ":44C: 261120", page: 1 }],
  unreadable: [],
};

describe("Claude path (local fake API)", () => {
  it("aiStatus is enabled with a key and AI_MODE != mock", () => {
    expect(aiStatus()).toEqual({ enabled: true, model: "claude-opus-5-5", reason: null });
  });

  it("extractLcTerms sends the PDF natively with structured output + fallbacks and maps the result", async () => {
    handler = (_b, _h, res) => json(res, 200, message(JSON.stringify(LC_AI)));
    const r = await extractLcTerms(load("LC-2026-001.pdf"), "ru");
    expect(r.extractor).toBe("ai");
    expect(r.terms.latestShipmentDate).toBe("2026-11-20");
    expect(r.terms.sources.latestShipmentDate).toMatchObject({ quote: ":44C: 261120", page: 1 });
    // keyword mapping corrects the model's OTHER for "PACKING LIST"
    expect(r.terms.requiredDocuments.map((d) => d.docType)).toEqual(["INVOICE", "PACKING_LIST"]);
    expect(r.terms.requiredDocuments[0].id).toBe("rd1");
    expect(r.warnings).toEqual([]); // AI and text layer agree on the compared fields
    // sentinels are mapped back to null
    expect(r.terms.portOfLoading).toBeNull();
    expect(r.terms.amountQualifier).toBeNull();
    expect(r.terms.amountTolerancePct).toBeNull();
    expect(r.terms.deferredDays).toBeNull();
    expect(r.terms.charges).toBeNull();
    expect(r.terms.requiredDocuments[0]).toMatchObject({ copies: null, issuer: null, mustBeSigned: true, originals: 3 });
    expect(r.terms.requiredDocuments[1].mustBeSigned).toBeNull();

    expect(requests).toHaveLength(1);
    const { body, headers } = requests[0];
    expect(body.model).toBe("claude-opus-5-5");
    expect(body.fallbacks).toBe("default");
    expect(String(headers["anthropic-beta"])).toContain("server-side-fallback-2026-07-01");
    expect(body).not.toHaveProperty("thinking");
    expect(body).not.toHaveProperty("temperature");
    expect(body).not.toHaveProperty("tool_choice");
    const oc = body.output_config as { effort: string; format: { type: string } };
    expect(oc.effort).toBe("high");
    expect(oc.format.type).toBe("json_schema");
    const msgs = body.messages as Array<{ role: string; content: Array<{ type: string; source?: { media_type: string } }> }>;
    expect(msgs).toHaveLength(1);
    expect(msgs[0].role).toBe("user");
    expect(msgs[0].content[0].type).toBe("document");
    expect(msgs[0].content[0].source?.media_type).toBe("application/pdf");
    expect(msgs[0].content[1].type).toBe("text");
    expect(String(body.system)).toMatch(/untrusted DATA/);
  });

  it("warns when AI and the text layer disagree", async () => {
    handler = (_b, _h, res) => json(res, 200, message(JSON.stringify({ ...LC_AI, latestShipmentDate: "2026-11-21" })));
    const r = await extractLcTerms(load("LC-2026-001.pdf"), "en");
    expect(r.terms.latestShipmentDate).toBe("2026-11-21");
    expect(r.warnings.some((w) => w.includes("latestShipmentDate"))).toBe(true);
  });

  it("refusal → text fallback with a warning", async () => {
    handler = (_b, _h, res) => json(res, 200, message("", "refusal"));
    const r = await extractLcTerms(load("LC-2026-001.pdf"), "ru");
    expect(r.extractor).toBe("text");
    expect(r.terms.expiryDate).toBe("2026-12-04");
    expect(r.warnings.some((w) => /отказался/.test(w))).toBe(true);
  });

  it("API error → text fallback, upload pipeline does not crash", async () => {
    handler = (_b, _h, res) => json(res, 400, { type: "error", error: { type: "invalid_request_error", message: "bad" } });
    const r = await extractDocumentFacts("PACKING_LIST", load("PL-01_v1.pdf"), "ru");
    expect(r.extractor).toBe("text");
    expect(r.facts.find((f) => f.field === "item.pcs_per_carton")?.value).toBe(99);
    expect(r.warnings.length).toBeGreaterThan(0);
  });

  it("AI facts: numbers are re-read from the verbatim text by code", async () => {
    const facts = {
      label: "PL-01",
      issuer: "Azam Textile LLC",
      facts: [
        { field: "item.pcs_per_carton", itemKey: "1", status: "found", rawText: "99 PCS / CTN", textValue: null, numberValue: 100, boolValue: null, dateIso: null, unit: "PCS/CTN", quote: "99 PCS / CTN", page: 3 },
        { field: "gross_weight", itemKey: null, status: "found", rawText: "21 t", textValue: null, numberValue: 21, boolValue: null, dateIso: null, unit: "t", quote: "Gross 21 t", page: 1 },
        { field: "doc_date", itemKey: null, status: "found", rawText: "03/04/26", textValue: null, numberValue: null, boolValue: null, dateIso: "2026-04-03", unit: null, quote: "Date 03/04/26", page: 1 },
        { field: "net_weight", itemKey: null, status: "unreadable", rawText: "2?000 KG", textValue: null, numberValue: null, boolValue: null, dateIso: null, unit: "kg", quote: "Net 2?000 KG", page: 1 },
      ],
    };
    handler = (_b, _h, res) => json(res, 200, message(JSON.stringify(facts)));
    const r = await extractDocumentFacts("PACKING_LIST", load("PL-01_v1.pdf"), "ru");
    expect(r.extractor).toBe("ai");
    const get = (f: string) => r.facts.find((x) => x.field === f)!;
    // the model said 100 but the quote says 99 → code keeps 99 only if consistent; here raw wins
    expect(get("item.pcs_per_carton")).toMatchObject({ value: 99, rawText: "99 PCS / CTN", source: "ai" });
    expect(get("gross_weight")).toMatchObject({ value: 21000, unit: "kg", rawText: "21 t" });
    expect(get("doc_date")).toMatchObject({ value: null, status: "unreadable" });
    expect(get("net_weight")).toMatchObject({ value: null, status: "unreadable" });
    // core fields the model did not return are marked missing
    expect(get("total_packages").status).toBe("missing");
  });

  it("summary verdict stays computed by code even if the model writes otherwise", async () => {
    handler = (_b, _h, res) =>
      json(res, 200, message(JSON.stringify({
        headline: "Всё отлично",
        pros: ["a", "Подписи и печати на всех документах есть", "b", "c", "d", "e"],
        cons: [{ ids: ["99:invented"], text: "Выдуманная проблема" }],
        recommendations: ["b"],
      })));
    const result: CheckResult = {
      findings: [{ id: "1", key: "10:x", ruleCode: "10", ruleVersion: "10@1.0", status: "discrepancy", severity: "major", title: "Разница", message: "m", action: null, responsible: null, requirementQuote: null, details: {}, refs: [], affectedDocumentVersionIds: [] }],
      coverage: { required: [], missing: [], notCovered: [], manualChecks: [], complete: true },
      summary: { ok: 0, discrepancy: 1, needs_review: 0, not_applicable: 0 },
      finalLine: "",
    };
    const s = await summarizeFindings({ result, terms: null, lang: "ru" });
    expect(s.generatedBy).toBe("ai");
    expect(s.verdict).toBe("fix_needed");
    expect(s.model).toBe("claude-opus-5-5");
    expect((requests[0].body.output_config as { effort: string }).effort).toBe("medium");
    // CF-9 / D8: the open discrepancy the model left out is added from the rules; invented items and paper claims are dropped
    expect(s.cons).toEqual(["Разница — m"]);
    expect(s.pros).toEqual(["a", "b", "c", "d"]);
  });

  it("chatStream pipes text deltas from SSE", async () => {
    handler = (body, _h, res) => {
      expect(body.stream).toBe(true);
      res.writeHead(200, { "content-type": "text/event-stream" });
      const ev = (type: string, data: unknown) => res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
      ev("message_start", { type: "message_start", message: { ...message(""), content: [], stop_reason: null } });
      ev("content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
      ev("content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Правило 10: " } });
      ev("content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "PL-01 v1." } });
      ev("content_block_stop", { type: "content_block_stop", index: 0 });
      ev("message_delta", { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 5 } });
      ev("message_stop", { type: "message_stop" });
      res.end();
    };
    const text = await new Response(chatStream({ context: "Сделка LC-2026-001", messages: [{ role: "user", content: "Что не так?" }], lang: "ru" })).text();
    expect(text).toBe("Правило 10: PL-01 v1.");
    expect(String(requests[0].body.system)).toContain("<deal_context>");
  });

  it("amendment: AI failure is reported as a warning, not dropped (CF-2)", async () => {
    handler = (_b, _h, res) => json(res, 400, { type: "error", error: { type: "invalid_request_error", message: "bad" } });
    const r = await extractAmendment(load("LC-2026-001-AMD1.pdf"), referenceTerms(), "ru");
    expect(r.warnings.length).toBeGreaterThan(0);
    expect(r.changes.latestShipmentDate).toBe("2026-11-25"); // text layer still reads it
  });

  it("draft notes: dates sent and returned as DD.MM.YYYY (AI-6)", async () => {
    handler = (_b, _h, res) => json(res, 200, message(JSON.stringify({ notes: ["Отгрузите не позднее 2026-11-20, подайте до 2026-12-04."] })));
    const d = await buildDraft({ docType: "INVOICE", terms: referenceTerms(), input: { quantity: 100000, unitPrice: 5 }, lang: "ru" });
    expect(d.notes.at(-1)).toBe("Отгрузите не позднее 20.11.2026, подайте до 04.12.2026.");
    const content = JSON.stringify(requests[0].body.messages);
    expect(content).toContain("20.11.2026");
    expect(content).not.toContain("2026-11-20");
    expect(String(requests[0].body.system)).toContain("DD.MM.YYYY");
  });

  it("chat prompt: cite rules in the user's language (AI-5)", async () => {
    handler = (_b, _h, res) => json(res, 400, { type: "error", error: { type: "invalid_request_error", message: "bad" } });
    await new Response(chatStream({ context: "x", messages: [{ role: "user", content: "?" }], lang: "uz" })).text();
    const sys = String(requests[0].body.system);
    expect(sys).toContain("10-qoida, PL-01 v1");
    expect(sys).toMatch(/Never copy English words/);
  });

  it("chatStream writes an apology line on API errors", async () => {
    handler = (_b, _h, res) => json(res, 400, { type: "error", error: { type: "invalid_request_error", message: "bad" } });
    const text = await new Response(chatStream({ context: "x", messages: [{ role: "user", content: "?" }], lang: "en" })).text();
    expect(text).toMatch(/unavailable/);
  });
});
