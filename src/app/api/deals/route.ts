import { requireUser } from "@/lib/server/auth";
import { handle, json, readJson } from "@/lib/server/http";
import { insertDeal } from "@/lib/server/repos/deals";
import { getSettings } from "@/lib/server/repos/users";
import { DealCreateZ } from "@/lib/server/schemas";
import { listDealSummaries } from "@/lib/server/services/deals";

export const GET = handle(async (req) => {
  const user = requireUser(req);
  return json({ deals: listDealSummaries(user.orgId) });
});

const AUTO_TITLE = { ru: "Новая сделка", uz: "Yangi bitim", en: "New deal" } as const;

export const POST = handle(async (req) => {
  const user = requireUser(req);
  const body = await readJson(req, DealCreateZ);
  const lang = body.reportLanguage ?? getSettings(user.id).lang;
  const title = body.title?.trim();
  const deal = insertDeal({
    orgId: user.orgId,
    title: title || AUTO_TITLE[lang],
    titleAuto: !title,
    mode: body.mode,
    lcNumber: null,
    reportLanguage: lang,
    transportMode: body.transportMode ?? "road",
    bankName: body.bankName ?? null,
    bankRole: body.bankRole ?? "unknown",
    plannedPresentationDate: null,
    plannedShipmentDate: null,
    createdBy: user.id,
  });
  return json({ deal }, { status: 201 });
});
