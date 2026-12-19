import { diffRuns } from "@/lib/engine";
import { requireRun } from "@/lib/server/access";
import { requireUser } from "@/lib/server/auth";
import { handle, json, type RouteCtx } from "@/lib/server/http";
import { previousDoneRun } from "@/lib/server/repos/runs";

type Ctx = RouteCtx<{ id: string }>;

export const GET = handle(async (req, ctx: Ctx) => {
  const user = requireUser(req);
  const { run } = requireRun(user, (await ctx.params).id);
  const prev = previousDoneRun(run);
  const diff = prev?.result && run.result ? diffRuns(prev.result.findings, run.result.findings) : null;
  return json({ run, diff, previousRunId: prev?.id ?? null });
});
