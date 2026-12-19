/** Helpers for API integration tests: call route handlers directly with Request objects and a cookie jar. */
/* eslint-disable @typescript-eslint/no-explicit-any */
type Handler = (req: Request, ctx: any) => Promise<Response>;

export interface CallOpts {
  body?: unknown;
  form?: FormData;
  headers?: Record<string, string>;
  params?: Record<string, string>;
}

export interface CallResult<T = any> {
  status: number;
  headers: Headers;
  text: string;
  json: T;
}

let counter = 0;
export function uniqueEmail(prefix = "user"): string {
  counter++;
  return `${prefix}.${Date.now().toString(36)}.${counter}.${Math.random().toString(36).slice(2, 7)}@test.aniq`;
}

export class Client {
  cookie: string | null = null;

  async call<T = any>(handler: Handler | undefined, method: string, path: string, opts: CallOpts = {}): Promise<CallResult<T>> {
    if (!handler) throw new Error(`no handler for ${method} ${path}`);
    const headers = new Headers(opts.headers);
    let body: BodyInit | undefined;
    if (opts.form) body = opts.form;
    else if (opts.body !== undefined) {
      headers.set("Content-Type", "application/json");
      body = JSON.stringify(opts.body);
    }
    if (this.cookie) headers.set("cookie", this.cookie);
    const req = new Request(`http://localhost${path}`, { method, headers, body });
    const res = await handler(req, { params: Promise.resolve(opts.params ?? {}) });
    const setCookie = res.headers.get("set-cookie");
    if (setCookie) {
      const first = setCookie.split(";")[0];
      const [, value] = first.split("=");
      this.cookie = value ? first : null;
    }
    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return { status: res.status, headers: res.headers, text, json };
  }
}

export function fileForm(buf: Buffer | string, filename: string, extra: Record<string, string> = {}, type = "application/octet-stream"): FormData {
  const fd = new FormData();
  const bytes = typeof buf === "string" ? new TextEncoder().encode(buf) : new Uint8Array(buf);
  fd.append("file", new File([bytes], filename, { type }));
  for (const [k, v] of Object.entries(extra)) fd.append(k, v);
  return fd;
}
