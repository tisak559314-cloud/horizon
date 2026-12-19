import { z, ZodError } from "zod";

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export const notFound = (what = "Not found") => new HttpError(404, "not_found", what);
export const badRequest = (message: string, code = "bad_request") => new HttpError(400, code, message);
export const unauthorized = () => new HttpError(401, "unauthorized", "Требуется вход");
export const conflict = (message: string, code = "conflict") => new HttpError(409, code, message);

export function json(data: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json; charset=utf-8");
  headers.set("Cache-Control", "no-store");
  return new Response(JSON.stringify(data), { ...init, headers });
}

export function errorResponse(status: number, code: string, message: string): Response {
  return json({ error: { code, message } }, { status });
}

function zodMessage(err: ZodError): string {
  return err.issues
    .slice(0, 5)
    .map((i) => (i.path.length ? `${i.path.join(".")}: ${i.message}` : i.message))
    .join("; ");
}

export type RouteCtx<P extends Record<string, string> = Record<string, string>> = { params: Promise<P> };

/**
 * Wrap a route handler: converts HttpError / ZodError / bad JSON into `{ error: { code, message } }`.
 * Unknown errors become 500 without leaking internals (no document content is ever logged).
 */
export function handle<C = unknown>(fn: (req: Request, ctx: C) => Promise<Response> | Response) {
  return async (req: Request, ctx: C): Promise<Response> => {
    try {
      return await fn(req, ctx);
    } catch (err) {
      if (err instanceof HttpError) return errorResponse(err.status, err.code, err.message);
      if (err instanceof ZodError) return errorResponse(400, "validation_error", zodMessage(err));
      if (err instanceof SyntaxError) return errorResponse(400, "bad_json", "Некорректный JSON");
      const name = err instanceof Error ? err.name : "Error";
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[aniq] ${req.method} ${safePath(req.url)} failed: ${name}: ${msg.slice(0, 300)}`);
      return errorResponse(500, "internal", "Внутренняя ошибка сервера");
    }
  };
}

function safePath(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return "?";
  }
}

/** application/json or any +json type, with or without parameters ("application/json; charset=utf-8"). */
export function isJsonContentType(ct: string | null): boolean {
  if (!ct) return false;
  const type = ct.split(";")[0].trim().toLowerCase();
  return type === "application/json" || /^application\/[a-z0-9.!#$&^_-]+\+json$/.test(type);
}

/**
 * Parses a JSON body. A non-empty body must be sent as application/json: text/plain and form encodings are the
 * "simple" requests a foreign page can send without a CORS preflight, so they are refused with 415 (CSRF defence
 * in depth; the Origin check lives in src/proxy.ts). An empty body is read as `{}`.
 */
export async function readJson<T extends z.ZodType>(req: Request, schema: T): Promise<z.infer<T>> {
  const text = await req.text();
  if (!text.trim()) return schema.parse({});
  if (!isJsonContentType(req.headers.get("content-type"))) {
    throw new HttpError(415, "unsupported_media_type", "Ожидается Content-Type: application/json");
  }
  return schema.parse(JSON.parse(text));
}

export async function params<P extends Record<string, string>>(ctx: RouteCtx<P>): Promise<P> {
  return await ctx.params;
}
