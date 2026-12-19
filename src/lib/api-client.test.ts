import { afterEach, describe, expect, it, vi } from "vitest";
import { api, ApiClientError, isSessionExpiry, onSessionExpired } from "./api-client";

function respond(status: number, body: unknown) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("session expiry (CRIT-4)", () => {
  it("is a 401 «unauthorized» from a data endpoint only", () => {
    expect(isSessionExpiry(401, "unauthorized", "/api/deals/1")).toBe(true);
    expect(isSessionExpiry(401, "unauthorized", "/api/notifications?limit=50")).toBe(true);
    // the auth endpoints answer 401 for their own reasons
    expect(isSessionExpiry(401, "invalid_credentials", "/api/auth/login")).toBe(false);
    expect(isSessionExpiry(401, "unauthorized", "/api/auth/me")).toBe(false);
    expect(isSessionExpiry(403, "forbidden", "/api/deals/1")).toBe(false);
    expect(isSessionExpiry(404, "not_found", "/api/deals/1")).toBe(false);
  });

  it("api() signals the expiry before rejecting, and only for an expiry", async () => {
    const seen: string[] = [];
    const off = onSessionExpired(() => seen.push("expired"));
    try {
      vi.stubGlobal("fetch", respond(401, { error: { code: "unauthorized", message: "Требуется вход" } }));
      await expect(api("/api/deals/x", { method: "PATCH", body: { title: "y" } })).rejects.toBeInstanceOf(ApiClientError);
      expect(seen).toEqual(["expired"]);

      vi.stubGlobal("fetch", respond(401, { error: { code: "invalid_credentials", message: "bad" } }));
      await expect(api("/api/auth/login", { method: "POST", body: {} })).rejects.toMatchObject({ status: 401, code: "invalid_credentials" });
      vi.stubGlobal("fetch", respond(404, { error: { code: "not_found", message: "no" } }));
      await expect(api("/api/deals/x")).rejects.toMatchObject({ status: 404 });
      expect(seen).toEqual(["expired"]);
    } finally {
      off();
    }
    // unsubscribed: no more calls
    vi.stubGlobal("fetch", respond(401, { error: { code: "unauthorized", message: "" } }));
    await expect(api("/api/deals")).rejects.toBeInstanceOf(ApiClientError);
    expect(seen).toEqual(["expired"]);
  });
});
