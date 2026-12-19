import { requireUser } from "@/lib/server/auth";
import { handle, json } from "@/lib/server/http";
import { getSettings } from "@/lib/server/repos/users";
import { sendTelegram } from "@/lib/server/services/telegram";

export const POST = handle(async (req) => {
  const user = requireUser(req);
  const s = getSettings(user.id);
  const text = s.lang === "ru" ? "Aniq: тестовое сообщение. Напоминания о сроках будут приходить сюда." : s.lang === "uz" ? "Aniq: test xabar. Muddatlar haqida eslatmalar shu yerga keladi." : "Aniq: test message. Deadline reminders will arrive here.";
  const r = await sendTelegram(s.telegramChatId, text);
  return json(r.ok ? { ok: true } : { ok: false, error: r.error });
});
