import { requireUser } from "@/lib/server/auth";
import { handle, json } from "@/lib/server/http";
import { getSettings } from "@/lib/server/repos/users";
import { sendPushToUser } from "@/lib/server/services/push";

export const POST = handle(async (req) => {
  const user = requireUser(req);
  const lang = getSettings(user.id).lang;
  const sent = await sendPushToUser(user.id, {
    title: "Aniq",
    body: lang === "ru" ? "Тестовое уведомление: всё работает" : lang === "uz" ? "Test bildirishnoma: hammasi ishlayapti" : "Test notification: it works",
    url: "/notifications",
    tag: "test",
  });
  return json({ ok: sent > 0, sent });
});
