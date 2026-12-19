import { describe, expect, it } from "vitest";
import * as me from "@/app/api/auth/me/route";
import { Client } from "../../../../../tests/api/helpers";

describe("GET /api/auth/me without a live session (P12 / HEALTH-2)", () => {
  it("answers 401 and drops a dead session cookie, so the next page load skips the probe", async () => {
    const c = new Client();
    c.cookie = "aniq_session=gone-token";
    const r = await c.call(me.GET, "GET", "/api/auth/me");
    expect(r.status).toBe(401);
    expect(r.json.error.code).toBe("unauthorized");
    expect(r.headers.get("set-cookie")).toMatch(/^aniq_session=;.*Max-Age=0/);
  });

  it("sets no cookie when there was none", async () => {
    const r = await new Client().call(me.GET, "GET", "/api/auth/me");
    expect(r.status).toBe(401);
    expect(r.headers.get("set-cookie")).toBeNull();
  });
});
