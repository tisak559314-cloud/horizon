import { clearSessionCookie, destroySession } from "@/lib/server/auth";
import { handle, json } from "@/lib/server/http";

export const POST = handle(async (req) => {
  destroySession(req);
  return json({ ok: true }, { headers: { "Set-Cookie": clearSessionCookie() } });
});
