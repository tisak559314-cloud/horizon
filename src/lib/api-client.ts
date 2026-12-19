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
    throw new ApiClientError(res.status, err.code, err.message);
  }
  return data as T;
}

/** Random idempotency key for a user action (one key per click). */
export function newIdempotencyKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Math.random()).slice(2);
}
