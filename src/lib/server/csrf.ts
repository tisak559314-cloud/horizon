/**
 * Same-origin check for state-changing API requests (CSRF). Pure: no Node APIs, runs in src/proxy.ts.
 *
 * Why not rely on SameSite=Lax: the app lives on a shared parent domain (horizon.livops.app) that is not on the
 * Public Suffix List, so every other *.livops.app site is "same-site" and the browser sends the session cookie
 * with its form posts. Only an exact origin match is safe.
 *
 * Rules for methods other than GET / HEAD / OPTIONS:
 *  - Origin header present → its host must equal the request's own public host (X-Forwarded-Host, Forwarded,
 *    Host, or ANIQ_PUBLIC_URL / ANIQ_PUBLIC_HOST), or the browser must report Sec-Fetch-Site: same-origin.
 *    "null" never matches.
 *  - No Origin → refuse when Sec-Fetch-Site says the request came from another site (cross-site / same-site).
 *  - Neither header → allowed: browsers always send at least one of them on such requests, so this is a
 *    non-browser client (curl, scripts/smoke.ts, server-to-server), which has no ambient cookie to abuse.
 */

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export type CsrfVerdict = { ok: true } | { ok: false; reason: string };

/** "Horizon.Livops.app:443" → "horizon.livops.app"; keeps non-default ports. */
export function normalizeHost(h: string | null | undefined): string | null {
  if (!h) return null;
  let v = h.trim().toLowerCase();
  if (!v) return null;
  if (v.endsWith(":443") || v.endsWith(":80")) v = v.replace(/:(443|80)$/, "");
  if (v.endsWith(".")) v = v.slice(0, -1);
  return v || null;
}

function hostOfUrl(u: string | null | undefined): string | null {
  if (!u) return null;
  try {
    return normalizeHost(new URL(u).host);
  } catch {
    return null;
  }
}

/** Hosts this request may legitimately come from (the app's own public host as the proxy chain reports it). */
export function expectedHosts(headers: Headers, env: Record<string, string | undefined> = process.env): Set<string> {
  const out = new Set<string>();
  const add = (h: string | null) => {
    if (h) out.add(h);
  };
  for (const part of (headers.get("x-forwarded-host") ?? "").split(",")) add(normalizeHost(part));
  // RFC 7239: Forwarded: for=…;host=example.com;proto=https
  for (const m of (headers.get("forwarded") ?? "").matchAll(/host="?([^;,"\s]+)"?/gi)) add(normalizeHost(m[1]));
  add(normalizeHost(headers.get("host")));
  add(hostOfUrl(env.ANIQ_PUBLIC_URL));
  add(normalizeHost(env.ANIQ_PUBLIC_HOST));
  return out;
}

export function checkSameOrigin(method: string, headers: Headers, env: Record<string, string | undefined> = process.env): CsrfVerdict {
  if (SAFE_METHODS.has(method.toUpperCase())) return { ok: true };
  const origin = headers.get("origin");
  if (origin !== null) {
    const host = origin.trim().toLowerCase() === "null" ? null : hostOfUrl(origin);
    if (!host) return { ok: false, reason: `bad origin ${origin.slice(0, 100)}` };
    const allowed = expectedHosts(headers, env);
    if (allowed.has(host)) return { ok: true };
    // The browser itself says the request is same-origin (Sec-Fetch-Site cannot be set by page scripts). Covers a
    // proxy that rewrites Host to an internal name without X-Forwarded-Host — the app must not lock its own users out.
    if (headers.get("sec-fetch-site")?.toLowerCase() === "same-origin") return { ok: true };
    return { ok: false, reason: `origin ${host} not in [${[...allowed].join(", ")}]` };
  }
  const site = headers.get("sec-fetch-site")?.toLowerCase();
  if (site === "cross-site" || site === "same-site") return { ok: false, reason: `sec-fetch-site ${site}` };
  return { ok: true };
}
