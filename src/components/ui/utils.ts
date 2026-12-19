/**
 * Small pure helpers shared by UI components (no React, safe in tests and on the server).
 */

/** Join class names, skipping falsy values. */
export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

/** Today's date (YYYY-MM-DD) in Asia/Tashkent, independent of the browser timezone. */
export function tashkentToday(now: Date = new Date()): string {
  // en-CA formats as YYYY-MM-DD
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** Whole days from `a` to `b` (b − a) for ISO dates "YYYY-MM-DD". Pure calendar math, no timezone shifts. */
export function daysBetween(a: string, b: string): number {
  const pa = /^(\d{4})-(\d{2})-(\d{2})/.exec(a);
  const pb = /^(\d{4})-(\d{2})-(\d{2})/.exec(b);
  if (!pa || !pb) return NaN;
  const ua = Date.UTC(+pa[1], +pa[2] - 1, +pa[3]);
  const ub = Date.UTC(+pb[1], +pb[2] - 1, +pb[3]);
  return Math.round((ub - ua) / 86_400_000);
}

export type CountdownTone = "ok" | "warn" | "bad" | "overdue";

/** Countdown colour by days left: mint > 10, amber 4–10, red 0–3, black when overdue. */
export function countdownTone(daysLeft: number): CountdownTone {
  if (daysLeft < 0) return "overdue";
  if (daysLeft <= 3) return "bad";
  if (daysLeft <= 10) return "warn";
  return "ok";
}

/** Human file size; returns the number and the unit key ("kb" | "mb") so callers can localize. */
export function fileSize(bytes: number): { n: string; unit: "kb" | "mb" } {
  if (bytes >= 1024 * 1024) return { n: (bytes / (1024 * 1024)).toFixed(bytes >= 10 * 1024 * 1024 ? 0 : 1), unit: "mb" };
  return { n: String(Math.max(1, Math.round(bytes / 1024))), unit: "kb" };
}

/**
 * Does a file match an `accept` string like ".pdf,.docx,image/*,application/pdf"?
 * Empty accept → everything matches.
 */
export function fileMatchesAccept(file: { name: string; type: string }, accept: string | undefined): boolean {
  if (!accept) return true;
  const name = file.name.toLowerCase();
  const type = (file.type || "").toLowerCase();
  return accept
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
    .some((rule) => {
      if (rule.startsWith(".")) return name.endsWith(rule);
      if (rule.endsWith("/*")) return type.startsWith(rule.slice(0, -1));
      return type === rule;
    });
}

/** Safe in-app redirect target from a `next` query value (blocks protocol-relative and absolute URLs). */
export function safeNext(next: string | null | undefined, fallback = "/deals"): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  return next;
}

/**
 * Link between /login and /register that keeps the visitor's `next` target (only a safe in-app one).
 * @example withNext("/register", "/deals/new?mode=check") // "/register?next=%2Fdeals%2Fnew%3Fmode%3Dcheck"
 */
export function withNext(path: string, next: string | null | undefined): string {
  const target = safeNext(next, "");
  return target ? `${path}?next=${encodeURIComponent(target)}` : path;
}

/** Initials for an avatar: "Dilnoza Karimova" → "DK". */
export function initials(name: string | null | undefined): string {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "A";
  return (parts[0][0] + (parts[1]?.[0] ?? "")).toUpperCase();
}

/** "LC-2026-001" must not break at its hyphens: swap them for non-breaking ones (U+2011) inside such references. */
export function noBreakRefs(text: string): string {
  return text.replace(/\b([A-Z]{2,4})-(\d[\d-]*)/g, (m) => m.replace(/-/g, "‑"));
}

/**
 * Human list of the formats in an `accept` string, for hints: ".pdf,.docx,.jpg,.jpeg,image/*" → "PDF, DOCX, JPG".
 * Only extension rules count (mime rules duplicate them); jpeg/htm fold into JPG/HTML.
 */
export function acceptLabel(accept: string | undefined): string {
  if (!accept) return "";
  const alias: Record<string, string> = { JPEG: "JPG", HTM: "HTML", TEXT: "TXT" };
  const seen: string[] = [];
  for (const rule of accept.split(",")) {
    const r = rule.trim();
    if (!r.startsWith(".")) continue;
    const up = r.slice(1).toUpperCase();
    const name = alias[up] ?? up;
    if (name && !seen.includes(name)) seen.push(name);
  }
  return seen.join(", ");
}

/** Whole percent 0–100 of bytes sent, never 100 before the last byte (so «100%» means really sent). */
export function uploadPercent(loaded: number, total: number): number {
  if (!total || total <= 0) return 0;
  if (loaded >= total) return 100;
  return Math.min(99, Math.max(0, Math.floor((loaded / total) * 100)));
}
