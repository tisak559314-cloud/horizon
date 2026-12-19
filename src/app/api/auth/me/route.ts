import { clearSessionCookie, getSessionUser, readCookie, SESSION_COOKIE } from "@/lib/server/auth";
import { handle, json, unauthorized } from "@/lib/server/http";
import { getOrg, getSettings } from "@/lib/server/repos/users";

export const GET = handle(async (req) => {
  const user = getSessionUser(req);
  if (!user) {
    const e = unauthorized();
    // a cookie whose session is gone (expired, logged out elsewhere): drop it, so the next page load knows the visitor
    // is anonymous (the layout's sessionHint) and skips this probe — no repeated 401 in the console
    const headers = readCookie(req, SESSION_COOKIE) ? { "Set-Cookie": clearSessionCookie() } : undefined;
    return json({ error: { code: e.code, message: e.message } }, { status: e.status, headers });
  }
  return json({ user, org: getOrg(user.orgId), settings: getSettings(user.id) });
});
