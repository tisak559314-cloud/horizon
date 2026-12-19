import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import type { Deal, User } from "@/lib/types";
import { getDb } from "./db";
import { HttpError, notFound, unauthorized } from "./http";
import { getDeal } from "./repos/deals";
import { getUser } from "./repos/users";
import { nowIso } from "./util";

export const SESSION_COOKIE = "aniq_session";
const SESSION_DAYS = 30;

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

export async function hashPassword(pw: string): Promise<string> {
  return bcrypt.hash(pw, 10);
}

export async function verifyPassword(pw: string, hash: string): Promise<boolean> {
  return bcrypt.compare(pw, hash);
}

function cookieSecure(): boolean {
  if (process.env.ANIQ_COOKIE_SECURE === "0") return false;
  if (process.env.ANIQ_COOKIE_SECURE === "1") return true;
  return process.env.NODE_ENV === "production";
}

/** Creates a session; returns the Set-Cookie header value. Only the sha256 of the token is stored. */
export function createSession(userId: string): string {
  const token = randomBytes(32).toString("base64url");
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_DAYS * 86400_000);
  getDb()
    .prepare("INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)")
    .run(sha(token), userId, now.toISOString(), expires.toISOString());
  return sessionCookie(token, SESSION_DAYS * 86400);
}

function sessionCookie(value: string, maxAge: number): string {
  const parts = [`${SESSION_COOKIE}=${value}`, "Path=/", "HttpOnly", "SameSite=Lax", `Max-Age=${maxAge}`];
  if (cookieSecure()) parts.push("Secure");
  return parts.join("; ");
}

export function clearSessionCookie(): string {
  return sessionCookie("", 0);
}

export function readCookie(req: Request, name: string): string | null {
  const header = req.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) {
      const v = part.slice(i + 1).trim();
      try {
        return decodeURIComponent(v);
      } catch {
        return v;
      }
    }
  }
  return null;
}

export function getSessionUser(req: Request): User | null {
  const token = readCookie(req, SESSION_COOKIE);
  if (!token) return null;
  const db = getDb();
  const row = db.prepare("SELECT user_id, expires_at FROM sessions WHERE id = ?").get(sha(token)) as
    | { user_id: string; expires_at: string }
    | undefined;
  if (!row) return null;
  if (row.expires_at < nowIso()) {
    db.prepare("DELETE FROM sessions WHERE id = ?").run(sha(token));
    return null;
  }
  return getUser(row.user_id);
}

export function requireUser(req: Request): User {
  const u = getSessionUser(req);
  if (!u) throw unauthorized();
  return u;
}

export function destroySession(req: Request): void {
  const token = readCookie(req, SESSION_COOKIE);
  if (token) getDb().prepare("DELETE FROM sessions WHERE id = ?").run(sha(token));
}

/** Loads a deal and enforces tenant isolation: other orgs get the same 404 as a missing deal. */
export function requireDeal(user: User, dealId: string): Deal {
  const deal = getDeal(dealId);
  if (!deal || deal.orgId !== user.orgId) throw notFound("Сделка не найдена");
  return deal;
}

export function forbidden(message = "Недостаточно прав"): HttpError {
  return new HttpError(403, "forbidden", message);
}
