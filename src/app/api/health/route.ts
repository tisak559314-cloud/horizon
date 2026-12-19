import { aiStatus } from "@/lib/ai";
import { handle, json } from "@/lib/server/http";

export const dynamic = "force-dynamic";

export const GET = handle(async (req) => {
  void new URL(req.url); // read the request so the handler is never prerendered
  return json({ ok: true, ai: aiStatus() });
});
