import { audit } from "@/lib/server/audit";
import { createSession, verifyPassword } from "@/lib/server/auth";
import { handle, HttpError, json, readJson } from "@/lib/server/http";
import { getUserWithHash } from "@/lib/server/repos/users";
import { LoginZ } from "@/lib/server/schemas";

export const POST = handle(async (req) => {
  const body = await readJson(req, LoginZ);
  const found = getUserWithHash(body.email);
  const ok = found ? await verifyPassword(body.password, found.hash) : false;
  if (!found || !ok) throw new HttpError(401, "invalid_credentials", "Неверный email или пароль");
  audit({ orgId: found.user.orgId, userId: found.user.id, action: "auth.login", entity: "user", entityId: found.user.id });
  return json({ user: found.user }, { headers: { "Set-Cookie": createSession(found.user.id) } });
});
