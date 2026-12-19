/**
 * End-to-end smoke test against a running Aniq server (production or dev).
 *
 *   npx next build
 *   AI_MODE=mock ANIQ_DATA_DIR=./data-smoke ANIQ_DB_PATH=./data-smoke/aniq.db npx next start -p 3100 &
 *   npx tsx scripts/smoke.ts http://localhost:3100
 *
 * Uses only the public HTTP API + page routes; never touches the DB directly.
 * Exit code 0 = all checks passed.
 */
import fs from "node:fs";
import path from "node:path";

const BASE = (process.argv[2] || process.env.SMOKE_URL || "http://localhost:3000").replace(/\/$/, "");
let cookie = "";
let passed = 0;
const failures: string[] = [];

function ok(cond: unknown, label: string): void {
  if (cond) {
    passed++;
    console.log(`  ok   ${label}`);
  } else {
    failures.push(label);
    console.log(`  FAIL ${label}`);
  }
}

async function req(method: string, url: string, opts: { body?: unknown; form?: FormData; headers?: Record<string, string> } = {}) {
  const headers: Record<string, string> = { ...(opts.headers ?? {}) };
  if (cookie) headers.cookie = cookie;
  let body: BodyInit | undefined;
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(opts.body);
  }
  const res = await fetch(BASE + url, { method, headers, body, redirect: "manual" });
  const setCookie = res.headers.get("set-cookie");
  if (setCookie) {
    const m = /aniq_session=([^;]*)/.exec(setCookie);
    if (m) cookie = `aniq_session=${m[1]}`;
  }
  const text = await res.text();
  let json: any = null; // eslint-disable-line @typescript-eslint/no-explicit-any
  try {
    json = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  return { status: res.status, headers: res.headers, text, json };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitForServer(): Promise<void> {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(BASE + "/api/health");
      if (r.ok) return;
    } catch {
      /* not up yet */
    }
    await sleep(1000);
  }
  throw new Error(`server at ${BASE} did not answer /api/health within 60 s`);
}

async function main() {
  console.log(`Aniq smoke → ${BASE}`);
  await waitForServer();

  // 1. health
  const h = await req("GET", "/api/health");
  ok(h.status === 200 && h.json?.ok === true, "GET /api/health → ok");
  console.log(`       ai: ${h.json?.ai?.enabled ? "on (" + h.json.ai.model + ")" : "demo mode"}`);

  // 2. demo login
  const l = await req("POST", "/api/auth/login", { body: { email: "demo@aniq.uz", password: "demo12345" } });
  ok(l.status === 200 && !!cookie, "login demo@aniq.uz sets session cookie");
  const me = await req("GET", "/api/auth/me");
  ok(me.status === 200 && me.json?.user?.email === "demo@aniq.uz", "GET /api/auth/me");

  // 3. check demo deal
  const demo = await req("POST", "/api/deals/demo", { body: { kind: "check" } });
  ok(demo.status === 201 || demo.status === 200, `POST /api/deals/demo check → ${demo.status}`);
  const dealId: string = demo.json?.deal?.id;
  let d = await req("GET", `/api/deals/${dealId}`);
  ok(d.status === 200 && d.json?.deal?.lcNumber === "LC-2026-001", "GET deal → LC-2026-001");
  const rule10Open = (f: { ruleCode: string; status: string }) => f.ruleCode === "10" && f.status === "discrepancy";
  ok(d.json?.latestRun?.result?.findings?.some(rule10Open), "latestRun has the rule 10 discrepancy (99 PCS/CTN)");
  const plV1 = d.json?.documents?.find((x: { docType: string; superseded: boolean }) => x.docType === "PACKING_LIST" && !x.superseded);
  ok(!!plV1, "PL-01 v1 present");

  // 4. upload PL v2 as multipart
  const samplePath = path.join(process.cwd(), "samples", "PL-01_v2.pdf");
  ok(fs.existsSync(samplePath), "samples/PL-01_v2.pdf exists");
  const form = new FormData();
  form.append("file", new Blob([fs.readFileSync(samplePath)], { type: "application/pdf" }), "PL-01_v2.pdf");
  form.append("docType", "PACKING_LIST");
  const up = await req("POST", `/api/deals/${dealId}/documents`, { form });
  ok(up.status === 201, `upload PL-01_v2.pdf → ${up.status}`);
  const v2Id: string = up.json?.document?.id;

  // 5. poll until ready
  let v2: { status: string; version: number; label: string; documentKey: string; statusMessage?: string } | undefined;
  for (let i = 0; i < 60; i++) {
    d = await req("GET", `/api/deals/${dealId}`);
    v2 = d.json?.documents?.find((x: { id: string }) => x.id === v2Id);
    if (v2 && (v2.status === "ready" || v2.status === "error")) break;
    await sleep(500);
  }
  ok(v2?.status === "ready", `PL v2 processed → ${v2?.status}${v2?.statusMessage ? " (" + v2.statusMessage + ")" : ""}`);
  ok(v2?.version === 2 && v2?.documentKey === plV1?.documentKey, "PL v2 is version 2 of the same document");
  ok(d.json?.latestRun?.stale === true, "previous run marked stale");

  // 6. check with Idempotency-Key twice
  const key = `smoke-${Date.now()}`;
  const c1 = await req("POST", `/api/deals/${dealId}/checks`, { headers: { "Idempotency-Key": key } });
  const c2 = await req("POST", `/api/deals/${dealId}/checks`, { headers: { "Idempotency-Key": key } });
  ok(c1.status === 201, `check run #1 → ${c1.status}`);
  ok(c2.status === 200 && c2.json?.run?.id === c1.json?.run?.id, "same Idempotency-Key → same run id");
  const runId: string = c1.json?.run?.id;
  ok(!c1.json?.run?.result?.findings?.some(rule10Open), "new run has no open rule 10 finding");

  // 7. diff closes rule 10
  const r = await req("GET", `/api/runs/${runId}`);
  ok(r.status === 200 && r.json?.diff?.closed?.some((f: { ruleCode: string }) => f.ruleCode === "10"), "run diff: rule 10 finding closed");

  // 8. roadmap demo + notifications + ics
  const rd = await req("POST", "/api/deals/demo", { body: { kind: "roadmap" } });
  ok(rd.status === 201 || rd.status === 200, `POST /api/deals/demo roadmap → ${rd.status}`);
  const roadmapId: string = rd.json?.deal?.id;
  const n = await req("GET", "/api/notifications");
  const reminder = n.json?.notifications?.find((x: { kind: string; dealId?: string; daysLeft?: number }) => x.kind === "deadline" && x.dealId === roadmapId);
  ok(n.status === 200 && !!reminder, `notifications contain a deadline reminder${reminder ? ": " + String(reminder.title) : ""}`);
  const ics = await req("GET", `/api/deals/${roadmapId}/calendar.ics`);
  ok(ics.status === 200 && (ics.headers.get("content-type") ?? "").includes("text/calendar") && ics.text.includes("BEGIN:VEVENT"), "calendar.ics is text/calendar with events");

  // 9. drafts: PACKING_LIST draft + attach
  const dr = await req("POST", `/api/deals/${dealId}/drafts`, {
    body: {
      docType: "PACKING_LIST",
      input: { docNumber: "PL-02", docDate: "2026-11-20", invoiceNumber: "INV-045", packages: [{ cartons: 1000, pcsPerCarton: 100, netWeightKg: 20000, grossWeightKg: 21000 }] },
    },
  });
  ok(dr.status === 201 && !!dr.json?.draft?.id, `POST drafts PACKING_LIST → ${dr.status}`);
  const draftId: string = dr.json?.draft?.id;
  const at = await req("POST", `/api/drafts/${draftId}/attach`);
  ok((at.status === 201 || at.status === 200) && at.json?.document?.source === "generated", `attach draft → ${at.status}`);

  // 10. chat streams text
  const ch = await req("POST", `/api/deals/${dealId}/chat`, { body: { messages: [{ role: "user", content: "Что с упаковочным листом?" }] } });
  ok(ch.status === 200 && (ch.headers.get("content-type") ?? "").includes("text/plain") && ch.text.trim().length > 0, `chat streams text (${ch.text.length} chars)`);

  // 11. pages
  const versionId = v2Id;
  const pages = [
    "/",
    "/login",
    "/register",
    "/deals",
    "/deals/new",
    `/deals/${dealId}`,
    `/deals/${dealId}?tab=check`,
    `/deals/${dealId}/documents/${versionId}`,
    "/calculator",
    "/rules",
    "/settings",
    "/notifications",
    `/deals/${dealId}/builder`,
    `/deals/${dealId}/builder/${draftId}`,
    `/deals/${dealId}/chat`,
    `/deals/${dealId}/costs`,
    `/deals/${dealId}/report/${runId}`,
    `/deals/${roadmapId}`,
  ];
  for (const p of pages) {
    const pg = await req("GET", p);
    ok(pg.status === 200 && pg.text.includes("</html>"), `GET ${p} → ${pg.status}`);
  }

  console.log(`\n${passed} passed, ${failures.length} failed`);
  if (failures.length) {
    for (const f of failures) console.log(`  - ${f}`);
    process.exit(1);
  }
}

main().catch((e) => {
  console.error("smoke crashed:", e instanceof Error ? e.message : e);
  process.exit(1);
});
