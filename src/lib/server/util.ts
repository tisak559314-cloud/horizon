import { randomBytes } from "node:crypto";
import path from "node:path";
import { todayInTashkent } from "@/lib/engine";

/** Short random id (url-safe). */
export function newId(prefix = ""): string {
  return prefix + randomBytes(12).toString("base64url");
}

export function nowIso(): string {
  return new Date().toISOString();
}

/** Today in Asia/Tashkent (YYYY-MM-DD). `ANIQ_TODAY` overrides it (demos / manual testing). */
export function today(): string {
  const forced = process.env.ANIQ_TODAY;
  if (forced && /^\d{4}-\d{2}-\d{2}$/.test(forced)) return forced;
  return todayInTashkent();
}

export function dataDir(): string {
  return path.resolve(/*turbopackIgnore: true*/ process.env.ANIQ_DATA_DIR || "./data");
}

/** Project root (where package.json lives) — used to find samples/. */
export function projectRoot(): string {
  return /*turbopackIgnore: true*/ process.cwd();
}

export function toJson(v: unknown): string {
  return JSON.stringify(v ?? null);
}

export function fromJson<T>(s: string | null | undefined, fallback: T): T {
  if (s === null || s === undefined || s === "") return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}

export function isIsoDate(s: unknown): s is string {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** "2026-11-20" → "20.11.2026" */
export function fmtDate(iso: string | null | undefined): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso ?? "";
  const [y, m, d] = iso.split("-");
  return `${d}.${m}.${y}`;
}

export function normLabel(s: string | null | undefined): string {
  return (s ?? "").replace(/\s+/g, "").toUpperCase();
}
