import { requireUser } from "@/lib/server/auth";
import { conflict, handle, json, readJson } from "@/lib/server/http";
import { deletePushSubByEndpoint, upsertPushSub } from "@/lib/server/repos/notifications";
import { PushSubscribeZ, PushUnsubscribeZ } from "@/lib/server/schemas";

/**
 * Registers this browser for Web Push. 409 `push_endpoint_taken` when the endpoint belongs to another account
 * (shared browser): the client should unsubscribe in the browser and subscribe again to get a fresh endpoint.
 */
export const POST = handle(async (req) => {
  const user = requireUser(req);
  const { subscription } = await readJson(req, PushSubscribeZ);
  const r = upsertPushSub(user.id, subscription.endpoint, subscription.keys.p256dh, subscription.keys.auth);
  if (r === "taken") throw conflict("Это устройство подписано на уведомления другого аккаунта", "push_endpoint_taken");
  return json({ ok: true });
});

/** Forgets this browser's subscription (only the caller's own). */
export const DELETE = handle(async (req) => {
  const user = requireUser(req);
  const { endpoint } = await readJson(req, PushUnsubscribeZ);
  const removed = deletePushSubByEndpoint(user.id, endpoint);
  return json({ ok: true, removed });
});
