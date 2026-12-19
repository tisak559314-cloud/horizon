import { requireUser } from "@/lib/server/auth";
import { handle, json, readJson } from "@/lib/server/http";
import { upsertPushSub } from "@/lib/server/repos/notifications";
import { PushSubscribeZ } from "@/lib/server/schemas";

export const POST = handle(async (req) => {
  const user = requireUser(req);
  const { subscription } = await readJson(req, PushSubscribeZ);
  upsertPushSub(user.id, subscription.endpoint, subscription.keys.p256dh, subscription.keys.auth);
  return json({ ok: true });
});
