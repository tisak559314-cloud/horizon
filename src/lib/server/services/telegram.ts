/** Telegram Bot API sender. Requires TELEGRAM_BOT_TOKEN and the user's chat id. Never throws; never logs the token. */
export async function sendTelegram(chatId: string | null | undefined, text: string): Promise<{ ok: boolean; error?: string }> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return { ok: false, error: "TELEGRAM_BOT_TOKEN не задан на сервере" };
  if (!chatId) return { ok: false, error: "Не указан Telegram chat id в настройках" };
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 10_000);
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text: text.slice(0, 4000), disable_web_page_preview: true }),
      signal: ctrl.signal,
    }).finally(() => clearTimeout(t));
    if (!res.ok) {
      let desc = `HTTP ${res.status}`;
      try {
        const j = (await res.json()) as { description?: string };
        if (j?.description) desc = j.description;
      } catch {
        /* ignore */
      }
      return { ok: false, error: desc };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error && err.name === "AbortError" ? "timeout" : "network error" };
  }
}
