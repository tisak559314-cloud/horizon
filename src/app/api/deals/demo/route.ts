import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { handle, json, readJson } from "@/lib/server/http";
import { createCheckDemo, createRoadmapDemo, findPristineDemo } from "@/lib/server/services/demo";

/** `fresh: true` always seeds a new copy; otherwise an untouched demo deal of the same kind is reopened (200). */
const Body = z.object({ kind: z.enum(["check", "roadmap"]).default("check"), fresh: z.boolean().optional() });

export const POST = handle(async (req) => {
  const user = requireUser(req);
  const { kind, fresh } = await readJson(req, Body);
  if (!fresh) {
    const existing = findPristineDemo(user, kind);
    if (existing) return json({ deal: existing }, { status: 200 });
  }
  const deal = kind === "roadmap" ? await createRoadmapDemo(user) : await createCheckDemo(user);
  return json({ deal }, { status: 201 });
});
