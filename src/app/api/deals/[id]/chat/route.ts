import { chatStream } from "@/lib/ai";
import { requireDeal, requireUser } from "@/lib/server/auth";
import { handle, readJson, type RouteCtx } from "@/lib/server/http";
import { getSettings } from "@/lib/server/repos/users";
import { ChatZ } from "@/lib/server/schemas";
import { buildChatContext } from "@/lib/server/services/chat";

type Ctx = RouteCtx<{ id: string }>;

export const POST = handle(async (req, ctx: Ctx) => {
  const user = requireUser(req);
  const deal = requireDeal(user, (await ctx.params).id);
  const { messages } = await readJson(req, ChatZ);
  // the context (rule results, deadlines) in the same language the assistant answers in
  const lang = getSettings(user.id).lang;
  const stream = chatStream({ context: buildChatContext(deal, lang), messages, lang });
  return new Response(stream, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
});
