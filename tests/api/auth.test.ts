import { describe, expect, it } from "vitest";
import * as health from "@/app/api/health/route";
import * as login from "@/app/api/auth/login/route";
import * as logout from "@/app/api/auth/logout/route";
import * as me from "@/app/api/auth/me/route";
import * as register from "@/app/api/auth/register/route";
import * as settings from "@/app/api/settings/route";
import { Client, uniqueEmail } from "./helpers";

describe("auth", () => {
  it("health is public and reports AI status (mock in tests)", async () => {
    const r = await new Client().call(health.GET, "GET", "/api/health");
    expect(r.status).toBe(200);
    expect(r.json.ok).toBe(true);
    expect(r.json.ai.enabled).toBe(false);
  });

  it("register → me → logout → me 401", async () => {
    const c = new Client();
    const email = uniqueEmail("reg");
    const r = await c.call(register.POST, "POST", "/api/auth/register", { body: { email, password: "secret123", name: "Тест", orgName: "Test LLC" } });
    expect(r.status).toBe(201);
    expect(r.json.user.email).toBe(email);
    expect(r.json.user).not.toHaveProperty("passwordHash");
    const sc = r.headers.get("set-cookie")!;
    expect(sc).toContain("aniq_session=");
    expect(sc).toContain("HttpOnly");
    expect(sc).toContain("SameSite=Lax");
    expect(sc).toContain("Path=/");

    const m = await c.call(me.GET, "GET", "/api/auth/me");
    expect(m.status).toBe(200);
    expect(m.json.org.name).toBe("Test LLC");
    expect(m.json.settings.reminderDays).toEqual([14, 10, 7, 3, 1, 0]);
    expect(m.json.settings.channels).toEqual({ inapp: true, push: true, telegram: false });

    const dup = await new Client().call(register.POST, "POST", "/api/auth/register", { body: { email, password: "secret123", name: "X", orgName: "Y" } });
    expect(dup.status).toBe(409);
    expect(dup.json.error.code).toBe("email_taken");

    const lo = await c.call(logout.POST, "POST", "/api/auth/logout");
    expect(lo.status).toBe(200);
    const m2 = await c.call(me.GET, "GET", "/api/auth/me");
    expect(m2.status).toBe(401);
    expect(m2.json.error.code).toBe("unauthorized");
  });

  it("seeded demo account can log in; wrong password is 401", async () => {
    const c = new Client();
    const bad = await c.call(login.POST, "POST", "/api/auth/login", { body: { email: "demo@aniq.uz", password: "nope" } });
    expect(bad.status).toBe(401);
    const ok = await c.call(login.POST, "POST", "/api/auth/login", { body: { email: "demo@aniq.uz", password: "demo12345" } });
    expect(ok.status).toBe(200);
    expect(ok.json.user.name).toBe("Дилноза");
    const m = await c.call(me.GET, "GET", "/api/auth/me");
    expect(m.json.org.name).toBe("Azam Textile LLC");
  });

  it("validates bodies and settings", async () => {
    const c = new Client();
    const r = await c.call(register.POST, "POST", "/api/auth/register", { body: { email: "x", password: "1" } });
    expect(r.status).toBe(400);
    expect(r.json.error.code).toBe("validation_error");
    await c.call(register.POST, "POST", "/api/auth/register", { body: { email: uniqueEmail(), password: "secret123", name: "A", orgName: "B" } });
    const p = await c.call(settings.PATCH, "PATCH", "/api/settings", { body: { lang: "uz", reminderDays: [10, 3, 10], channels: { telegram: true }, telegramChatId: "12345" } });
    expect(p.status).toBe(200);
    expect(p.json.settings.lang).toBe("uz");
    expect(p.json.settings.reminderDays).toEqual([10, 3]);
    expect(p.json.settings.channels).toEqual({ inapp: true, push: true, telegram: true });
    expect(p.json.settings.telegramChatId).toBe("12345");
  });

  it("protected endpoints require a session", async () => {
    const r = await new Client().call(settings.GET, "GET", "/api/settings");
    expect(r.status).toBe(401);
  });
});
