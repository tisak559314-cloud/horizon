import { requireUser } from "@/lib/server/auth";
import { handle, json } from "@/lib/server/http";
import { tick } from "@/lib/server/services/notifications";

/** Run the reminder scheduler now for the current user. */
export const POST = handle(async (req) => {
  const user = requireUser(req);
  const created = await tick(user.id);
  return json({ created });
});
