/**
 * Browser-side API client. All UI code calls the backend through `api()`.
 * Errors from the server have shape { error: { code, message } } and are thrown as ApiClientError.
 */
export class ApiClientError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

type Opts = Omit<RequestInit, "body"> & { body?: unknown; idempotencyKey?: string };

/* ───────── session expiry: one signal for every API call (fetch here, XHR uploads in components/ui/upload.ts) ───────── */

const expiredListeners = new Set<() => void>();

/**
 * A 401 «unauthorized» from a data endpoint means the session is gone (logged out in another tab, expired, cookie removed).
 * /api/auth/* answers 401 for its own reasons (wrong password, the anonymous session probe) — those are not an expiry.
 */
export function isSessionExpiry(status: number, code: string | undefined, path: string): boolean {
  return status === 401 && code === "unauthorized" && !/^\/api\/auth\//.test(path);
}

/** Subscribe to session expiry (AuthProvider drops the session and RequireAuth sends the user to /login?next=…). Returns unsubscribe. */
export function onSessionExpired(fn: () => void): () => void {
  expiredListeners.add(fn);
  return () => {
    expiredListeners.delete(fn);
  };
}

export function notifySessionExpired(): void {
  for (const fn of [...expiredListeners]) fn();
}

export async function api<T>(path: string, opts: Opts = {}): Promise<T> {
  const { body, idempotencyKey, headers, ...rest } = opts;
  const h = new Headers(headers);
  let payload: BodyInit | undefined;
  if (body instanceof FormData) {
    payload = body;
  } else if (body !== undefined) {
    h.set("Content-Type", "application/json");
    payload = JSON.stringify(body);
  }
  if (idempotencyKey) h.set("Idempotency-Key", idempotencyKey);
  const res = await fetch(path, { ...rest, headers: h, body: payload, credentials: "same-origin", cache: "no-store" });
  const ct = res.headers.get("content-type") ?? "";
  const data = ct.includes("application/json") ? await res.json() : await res.text();
  if (!res.ok) {
    const err = (data && typeof data === "object" && "error" in data ? (data as { error: { code: string; message: string } }).error : null) ?? {
      code: "http_" + res.status,
      message: typeof data === "string" ? data : res.statusText,
    };
    // tell the auth state first (same tick as the caller's error handling, so the gated page swaps to the login redirect
    // instead of painting a «Требуется вход» box)
    if (isSessionExpiry(res.status, err.code, path)) notifySessionExpired();
    throw new ApiClientError(res.status, err.code, err.message);
  }
  return data as T;
}

/** Random idempotency key for a user action (one key per click). */
export function newIdempotencyKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Math.random()).slice(2);
}
