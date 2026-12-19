import { requireUser } from "@/lib/server/auth";
import { handle, json } from "@/lib/server/http";
import { getOrg, getSettings } from "@/lib/server/repos/users";

export const GET = handle(async (req) => {
  const user = requireUser(req);
  return json({ user, org: getOrg(user.orgId), settings: getSettings(user.id) });
});
