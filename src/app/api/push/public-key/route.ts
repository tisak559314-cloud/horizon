import { requireUser } from "@/lib/server/auth";
import { handle, json } from "@/lib/server/http";
import { vapidPublicKey } from "@/lib/server/services/push";

export const GET = handle(async (req) => {
  requireUser(req);
  return json({ key: vapidPublicKey() });
});
