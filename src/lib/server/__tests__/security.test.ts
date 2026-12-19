import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { isPlausibleIso } from "@/lib/engine/dates";
import { proxy } from "@/proxy";
import { checkSameOrigin, expectedHosts } from "../csrf";
import { HttpError, isJsonContentType, readJson } from "../http";
import { DateZ, DraftCreateZ, isAllowedPushEndpoint, PushSubscribeZ, TaskCreateZ } from "../schemas";
import { DEFAULT_UID_HOST, icsUidHost } from "../services/ics";

const H = (h: Record<string, string>) => new Headers(h);
const noEnv = {};

describe("CSRF same-origin check (SEC-1)", () => {
  it("lets safe methods through whatever the origin", () => {
    for (const m of ["GET", "HEAD", "OPTIONS"]) expect(checkSameOrigin(m, H({ origin: "https://evil.example", host: "horizon.livops.app" }), noEnv).ok).toBe(true);
  });

  it("accepts the app's own origin behind the proxy (X-Forwarded-Host) and on localhost (Host)", () => {
    expect(checkSameOrigin("POST", H({ origin: "https://horizon.livops.app", host: "0.0.0.0:3000", "x-forwarded-host": "horizon.livops.app" }), noEnv).ok).toBe(true);
    expect(checkSameOrigin("POST", H({ origin: "https://horizon.livops.app", host: "horizon.livops.app" }), noEnv).ok).toBe(true);
    expect(checkSameOrigin("DELETE", H({ origin: "http://localhost:3000", host: "localhost:3000" }), noEnv).ok).toBe(true);
    expect(checkSameOrigin("PATCH", H({ origin: "https://HORIZON.livops.app:443", host: "horizon.livops.app" }), noEnv).ok).toBe(true);
    expect(checkSameOrigin("POST", H({ origin: "https://app.example.com", host: "10.0.0.5:3000" }), { ANIQ_PUBLIC_URL: "https://app.example.com" }).ok).toBe(true);
  });

  it("accepts a browser-reported same-origin request when the proxy hides the public host", () => {
    const internal = { origin: "https://horizon.livops.app", host: "127.0.0.1:3000" };
    expect(checkSameOrigin("POST", H({ ...internal, "sec-fetch-site": "same-origin" }), noEnv).ok).toBe(true);
    expect(checkSameOrigin("POST", H(internal), noEnv).ok).toBe(false);
    expect(checkSameOrigin("POST", H({ origin: "https://evil.livops.app", host: "horizon.livops.app", "sec-fetch-site": "same-site" }), noEnv).ok).toBe(false);
  });

  it("refuses a sibling subdomain, a foreign site, a different port and the null origin", () => {
    const host = { host: "horizon.livops.app", "x-forwarded-host": "horizon.livops.app" };
    expect(checkSameOrigin("POST", H({ ...host, origin: "https://evil.livops.app" }), noEnv).ok).toBe(false);
    expect(checkSameOrigin("DELETE", H({ ...host, origin: "https://evil.example" }), noEnv).ok).toBe(false);
    expect(checkSameOrigin("POST", H({ origin: "http://localhost:4000", host: "localhost:3000" }), noEnv).ok).toBe(false);
    expect(checkSameOrigin("POST", H({ ...host, origin: "null" }), noEnv).ok).toBe(false);
  });

  it("without Origin: refuses cross-site / same-site fetch metadata, allows non-browser clients", () => {
    expect(checkSameOrigin("POST", H({ host: "horizon.livops.app", "sec-fetch-site": "same-site" }), noEnv).ok).toBe(false);
    expect(checkSameOrigin("POST", H({ host: "horizon.livops.app", "sec-fetch-site": "cross-site" }), noEnv).ok).toBe(false);
    expect(checkSameOrigin("POST", H({ host: "horizon.livops.app", "sec-fetch-site": "same-origin" }), noEnv).ok).toBe(true);
    expect(checkSameOrigin("POST", H({ host: "localhost:3100" }), noEnv).ok).toBe(true);
  });

  it("reads every proxy host header", () => {
    const hosts = expectedHosts(H({ host: "0.0.0.0:3000", "x-forwarded-host": "a.example, b.example", forwarded: 'for=1.2.3.4;host="c.example";proto=https' }), noEnv);
    expect([...hosts].sort()).toEqual(["0.0.0.0:3000", "a.example", "b.example", "c.example"]);
  });

  it("src/proxy.ts answers 403 JSON for a foreign origin and passes the app's own requests", async () => {
    const bad = proxy(new NextRequest("http://localhost:3000/api/deals", { method: "POST", headers: { origin: "https://evil.livops.app", host: "localhost:3000" } }));
    expect(bad.status).toBe(403);
    expect((await bad.json()).error.code).toBe("forbidden_origin");
    const good = proxy(new NextRequest("http://localhost:3000/api/deals", { method: "POST", headers: { origin: "http://localhost:3000", host: "localhost:3000" } }));
    expect(good.status).toBe(200);
    expect(good.headers.get("x-middleware-next")).toBe("1");
  });
});

describe("readJson content type (SEC-1)", () => {
  const req = (body: string, ct?: string) => new Request("http://localhost/api/x", { method: "POST", body, headers: ct ? { "content-type": ct } : {} });

  it("recognises JSON media types", () => {
    expect(isJsonContentType("application/json")).toBe(true);
    expect(isJsonContentType("application/json; charset=utf-8")).toBe(true);
    expect(isJsonContentType("application/merge-patch+json")).toBe(true);
    expect(isJsonContentType("text/plain")).toBe(false);
    expect(isJsonContentType("application/x-www-form-urlencoded")).toBe(false);
    expect(isJsonContentType(null)).toBe(false);
  });

  it("refuses a text/plain JSON body with 415, reads an empty body as {}", async () => {
    await expect(readJson(req('{"title":"x"}', "text/plain"), TaskCreateZ.partial())).rejects.toMatchObject({ status: 415, code: "unsupported_media_type" });
    await expect(readJson(req('{"title":"x"}'), TaskCreateZ.partial())).rejects.toBeInstanceOf(HttpError);
    expect(await readJson(req("", "text/plain"), TaskCreateZ.partial())).toEqual({});
    expect(await readJson(req('{"title":"x"}', "application/json"), TaskCreateZ.partial())).toEqual({ title: "x" });
  });
});

describe("DateZ / isPlausibleIso (VAL-1, RM-1, DD-4)", () => {
  it("rejects impossible calendar dates and years outside 2000–2100", () => {
    for (const bad of ["2026-02-31", "2026-12-32", "2026-13-45", "9999-99-99", "0000-00-00", "1999-12-31", "2101-01-01", "2026-2-3"]) {
      expect(DateZ.safeParse(bad).success, bad).toBe(false);
      expect(isPlausibleIso(bad), bad).toBe(false);
    }
    for (const ok of ["2026-02-28", "2028-02-29", "2000-01-01", "2100-12-31"]) {
      expect(DateZ.safeParse(ok).success, ok).toBe(true);
      expect(isPlausibleIso(ok), ok).toBe(true);
    }
    expect(isPlausibleIso("2027-02-29")).toBe(false);
  });
});

describe("draft schema (AI-12)", () => {
  it("an invoice needs quantity and unit price above zero; other documents are not affected", () => {
    expect(DraftCreateZ.safeParse({ docType: "INVOICE", input: { quantity: 0, unitPrice: 5 } }).success).toBe(false);
    expect(DraftCreateZ.safeParse({ docType: "INVOICE", input: { quantity: 10, unitPrice: 0 } }).success).toBe(false);
    expect(DraftCreateZ.safeParse({ docType: "INVOICE", input: { quantity: 10, unitPrice: 5 } }).success).toBe(true);
    expect(DraftCreateZ.safeParse({ docType: "INVOICE", input: {} }).success).toBe(true);
    expect(DraftCreateZ.safeParse({ docType: "COVER_LETTER", input: { quantity: 0 } }).success).toBe(true);
    const row = { cartons: 10, pcsPerCarton: 24 };
    expect(DraftCreateZ.safeParse({ docType: "PACKING_LIST", input: { packages: [row] } }).success).toBe(true);
    expect(DraftCreateZ.safeParse({ docType: "PACKING_LIST", input: { packages: [{ ...row, cartons: 0 }] } }).success).toBe(false);
    expect(DraftCreateZ.safeParse({ docType: "PACKING_LIST", input: { packages: [{ ...row, pcsPerCarton: 0 }] } }).success).toBe(false);
  });
});

describe("push subscription validation (SEC-3)", () => {
  const p256dh = Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 7)]).toString("base64url");
  const auth = Buffer.alloc(16, 3).toString("base64url");
  const sub = (endpoint: string, keys = { p256dh, auth }) => ({ subscription: { endpoint, keys } });

  it("accepts the real push services only, over https", () => {
    for (const ok of [
      "https://fcm.googleapis.com/fcm/send/abc:def",
      "https://updates.push.services.mozilla.com/wpush/v2/gAAA",
      "https://web.push.apple.com/QGx",
      "https://wns2-par02p.notify.windows.com/w/?token=abc",
    ]) expect(isAllowedPushEndpoint(ok), ok).toBe(true);
    for (const bad of [
      "http://127.0.0.1:22/",
      "http://fcm.googleapis.com/fcm/send/x",
      "https://fcm.googleapis.com:8443/x",
      "https://evil.example/fcm.googleapis.com",
      "https://fcm.googleapis.com.evil.example/x",
      "https://notify.windows.com/x",
      "https://user:pw@fcm.googleapis.com/x",
      "https://169.254.169.254/latest",
    ]) expect(isAllowedPushEndpoint(bad), bad).toBe(false);
  });

  it("checks key lengths: p256dh is a 65-byte uncompressed point, auth 16 bytes", () => {
    const ep = "https://fcm.googleapis.com/fcm/send/abc";
    expect(PushSubscribeZ.safeParse(sub(ep)).success).toBe(true);
    expect(PushSubscribeZ.safeParse(sub(ep, { p256dh: "a", auth: "b" })).success).toBe(false);
    expect(PushSubscribeZ.safeParse(sub(ep, { p256dh, auth: Buffer.alloc(15).toString("base64url") })).success).toBe(false);
    const compressed = Buffer.concat([Buffer.from([2]), Buffer.alloc(64, 7)]).toString("base64url");
    expect(PushSubscribeZ.safeParse(sub(ep, { p256dh: compressed, auth })).success).toBe(false);
    expect(PushSubscribeZ.safeParse(sub("http://127.0.0.1:22/")).success).toBe(false);
  });
});

describe("web-push runtime import (PUSH-1)", () => {
  it("generates and persists VAPID keys with the real web-push module", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aniq-vapid-"));
    const prev = { data: process.env.ANIQ_DATA_DIR, pub: process.env.VAPID_PUBLIC_KEY, priv: process.env.VAPID_PRIVATE_KEY };
    process.env.ANIQ_DATA_DIR = dir;
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
    globalThis.__aniqVapid = undefined;
    try {
      const wp = await import("web-push");
      expect(typeof wp.generateVAPIDKeys).toBe("function");
      expect(typeof wp.sendNotification).toBe("function");
      const { vapidPublicKey, getVapid } = await import("../services/push");
      const key = vapidPublicKey();
      expect(Buffer.from(key, "base64url").length).toBe(65);
      expect(JSON.parse(fs.readFileSync(path.join(dir, "vapid.json"), "utf8")).publicKey).toBe(key);
      globalThis.__aniqVapid = undefined;
      expect(getVapid().publicKey).toBe(key); // read back from disk, not regenerated
    } finally {
      globalThis.__aniqVapid = undefined;
      process.env.ANIQ_DATA_DIR = prev.data;
      if (prev.pub) process.env.VAPID_PUBLIC_KEY = prev.pub;
      if (prev.priv) process.env.VAPID_PRIVATE_KEY = prev.priv;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("ics UID host (RM-4, ICS-1)", () => {
  it("is a stable public domain, never a bind address", () => {
    expect(icsUidHost({})).toBe(DEFAULT_UID_HOST);
    expect(icsUidHost({ ANIQ_PUBLIC_HOST: "0.0.0.0" })).toBe(DEFAULT_UID_HOST);
    expect(icsUidHost({ ANIQ_PUBLIC_HOST: "localhost" })).toBe(DEFAULT_UID_HOST);
    expect(icsUidHost({ ANIQ_PUBLIC_HOST: "::1" })).toBe(DEFAULT_UID_HOST);
    expect(icsUidHost({ ANIQ_PUBLIC_HOST: "Horizon.Livops.app:443" })).toBe("horizon.livops.app");
  });
});
