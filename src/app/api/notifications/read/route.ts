import { requireUser } from "@/lib/server/auth";
import { handle, json, readJson } from "@/lib/server/http";
import { markRead } from "@/lib/server/repos/notifications";
import { ReadZ } from "@/lib/server/schemas";

export const POST = handle(async (req) => {
  const user = requireUser(req);
  const body = await readJson(req, ReadZ);
  markRead(user.id, body.all || !body.ids ? "all" : body.ids);
  return json({ ok: true });
});
