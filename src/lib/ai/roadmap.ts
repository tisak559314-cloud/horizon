/**
 * AI-only roadmap additions: LC-specific tasks (special certificates, inspection, insurance, legalisation…)
 * derived from 46A / 47A wording. Deadlines are validated by code (ISO, ≥ today, ≤ expiry). [] when AI is off.
 */
import type { LcTerms, Lang, RoadmapTask } from "@/lib/types";
import { aiEnabled, aiParse, UNTRUSTED_DATA_RULES } from "./client";
import { RoadmapSchema } from "./schemas";
import { isIsoDate } from "./util";

type Suggested = Pick<RoadmapTask, "kind" | "title" | "description" | "dueDate" | "responsible" | "docType">;

export async function suggestRoadmapTasks(opts: {
  terms: LcTerms;
  baseTasks: Array<Pick<RoadmapTask, "kind" | "title" | "dueDate">>;
  today: string;
  lang: Lang;
}): Promise<Suggested[]> {
  if (!aiEnabled()) return [];
  const { terms } = opts;
  const langName = { ru: "Russian", uz: "Uzbek (Latin script)", en: "English" }[opts.lang];
  const lastDate = terms.latestShipmentDate ?? terms.expiryDate;
  const system = [
    "You help an Uzbek exporter plan the work needed to comply with a documentary letter of credit.",
    `Write task titles and descriptions in ${langName}; titles max 70 characters, imperative, no jargon.`,
    "You receive the LC requirements and the tasks already planned by code. Suggest ONLY additional tasks that are specific to this LC and not already covered:",
    "special certificates or their legalisation, inspection, insurance, beneficiary statements/certificates, samples, booking, courier of originals, amendments to request for conditions that look impossible to meet.",
    "Every task must be traceable to a verbatim quote of the LC (basisQuote). If nothing extra is needed, return an empty list. Max 6 tasks.",
    `Due dates: YYYY-MM-DD, not before ${opts.today}${terms.expiryDate ? ` and not after ${terms.expiryDate}` : ""}; documents issued before shipment should be due before ${lastDate ?? "the latest shipment date"}. Use null if unsure.`,
    "Do not invent requirements that are not in the LC.",
    "",
    UNTRUSTED_DATA_RULES,
  ].join("\n");
  const lcData = {
    lcNumber: terms.lcNumber,
    goods: terms.goodsDescription,
    incoterms: terms.incoterms,
    transportMode: terms.transportMode,
    latestShipmentDate: terms.latestShipmentDate,
    presentationPeriodDays: terms.presentationPeriodDays,
    expiryDate: terms.expiryDate,
    requiredDocuments: terms.requiredDocuments.map((d) => ({ docType: d.docType, wording: d.description, issuer: d.issuer })),
    additionalConditions: terms.additionalConditions.map((c) => c.text),
  };
  const r = await aiParse({
    schema: RoadmapSchema,
    system,
    content: `<terms>\n${JSON.stringify(lcData)}\n</terms>\n<planned>\n${JSON.stringify(opts.baseTasks)}\n</planned>\nSuggest additional tasks.`,
    effort: "medium",
    lang: opts.lang,
    maxTokens: 8000,
  });
  if (!r.data) return [];
  const baseTitles = new Set(opts.baseTasks.map((t) => t.title.trim().toLowerCase()));
  const out: Suggested[] = [];
  for (const t of r.data.tasks.slice(0, 6)) {
    if (!t.title.trim() || baseTitles.has(t.title.trim().toLowerCase())) continue;
    let due = isIsoDate(t.dueDate) ? t.dueDate : null;
    if (due && due < opts.today) due = opts.today;
    if (due && terms.expiryDate && due > terms.expiryDate) due = terms.expiryDate;
    const basis = t.basisQuote ? `\n«${t.basisQuote.slice(0, 200)}»` : "";
    out.push({
      kind: t.kind,
      title: t.title.trim().slice(0, 120),
      description: (t.description.trim() + basis).slice(0, 600) || null,
      dueDate: due,
      responsible: t.responsible,
      docType: t.docType as Suggested["docType"],
    });
  }
  return out;
}
