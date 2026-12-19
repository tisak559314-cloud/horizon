import { createSession, hashPassword } from "@/lib/server/auth";
import { conflict, handle, json, readJson } from "@/lib/server/http";
import { createOrgWithUser, getUserWithHash } from "@/lib/server/repos/users";
import { RegisterZ } from "@/lib/server/schemas";

export const POST = handle(async (req) => {
  const body = await readJson(req, RegisterZ);
  if (getUserWithHash(body.email)) throw conflict("Пользователь с таким email уже есть", "email_taken");
  const user = createOrgWithUser({ email: body.email, name: body.name, orgName: body.orgName, passwordHash: await hashPassword(body.password) });
  return json({ user }, { status: 201, headers: { "Set-Cookie": createSession(user.id) } });
});
