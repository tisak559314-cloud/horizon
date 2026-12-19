import { requireDeal, requireUser } from "@/lib/server/auth";
import { handle, type RouteCtx } from "@/lib/server/http";
import { listTasks } from "@/lib/server/repos/tasks";
import { getSettings } from "@/lib/server/repos/users";
import { buildIcs } from "@/lib/server/services/ics";

type Ctx = RouteCtx<{ id: string }>;

export const GET = handle(async (req, ctx: Ctx) => {
  const user = requireUser(req);
  const deal = requireDeal(user, (await ctx.params).id);
  let host = "aniq.local";
  try {
    host = new URL(req.url).hostname || host;
  } catch {
    /* ignore */
  }
  const ics = buildIcs(deal, listTasks(deal.id), getSettings(user.id).lang, host);
  const name = (deal.lcNumber || "deal").replace(/[^\w.-]+/g, "_");
  return new Response(ics, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="aniq-${name}.ics"`,
      "Cache-Control": "no-store",
    },
  });
});
