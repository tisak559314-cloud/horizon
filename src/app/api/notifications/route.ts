import { requireUser } from "@/lib/server/auth";
import { handle, json } from "@/lib/server/http";
import { listNotifications, unreadCount } from "@/lib/server/repos/notifications";

export const GET = handle(async (req) => {
  const user = requireUser(req);
  return json({ notifications: listNotifications(user.id), unread: unreadCount(user.id) });
});
