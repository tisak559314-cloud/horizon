import { buildRoadmap } from "@/lib/engine";
import { suggestRoadmapTasks } from "@/lib/ai";
import type { Deal, DocType, MilestoneKind, Responsible, RoadmapTask } from "@/lib/types";
import { getDeal } from "../repos/deals";
import { deleteTask, insertTask, listTasks, updateTask } from "../repos/tasks";
import { isIsoDate, today } from "../util";
import { actualShipmentDateFor, lcState, presentDocTypes } from "./context";

type NewTask = Omit<RoadmapTask, "id" | "dealId" | "createdAt" | "completedAt" | "status"> & { status?: RoadmapTask["status"] };

const KINDS: MilestoneKind[] = [
  "lc_review", "amendment", "production", "certificate", "transport_booking", "document_prep", "shipment",
  "transport_doc", "precheck", "presentation", "expiry", "payment", "repatriation", "custom",
];
const RESPONSIBLE: Responsible[] = ["warehouse", "accountant", "logistics", "manager", "bank", "specialist", "issuer"];
const DOC_TYPES: DocType[] = [
  "LC", "LC_AMENDMENT", "INVOICE", "PACKING_LIST", "CMR", "CERT_ORIGIN", "BILL_OF_LADING", "AIR_WAYBILL", "INSURANCE", "INSPECTION", "OTHER",
];

function matchKey(t: Pick<RoadmapTask, "kind" | "docType" | "title" | "source">): string {
  const base = `${t.source}|${t.kind}|${t.docType ?? ""}`;
  return t.source === "rules" && t.kind !== "custom" ? base : `${base}|${t.title.trim().toLowerCase()}`;
}

/**
 * Regenerates the roadmap from the effective LC terms: engine tasks (hard deadlines + preparation) merged with
 * validated AI suggestions. Existing tasks matched by kind+docType keep their id, status and completedAt;
 * user-created tasks are never touched. Returns the full task list.
 */
export async function regenerateRoadmap(dealId: string, opts: { ai?: boolean } = {}): Promise<RoadmapTask[]> {
  const useAi = opts.ai !== false;
  const deal = getDeal(dealId);
  if (!deal) return [];
  const { terms } = lcState(dealId);
  if (!terms) return listTasks(dealId);
  const t0 = today();
  // only the transport document's date is a shipment: the engine takes the planned date from deal.plannedShipmentDate
  // itself, and must not mark «Отгрузка» done or «отгружено» on a plan
  const shipmentDate = actualShipmentDateFor(deal);

  const base = buildRoadmap(terms, {
    today: t0,
    deal: { transportMode: deal.transportMode, bankRole: deal.bankRole, plannedShipmentDate: deal.plannedShipmentDate },
    presentDocTypes: presentDocTypes(dealId),
    shipmentDate,
    lang: deal.reportLanguage,
  }) as NewTask[];

  // previously suggested AI tasks, kept as they are when no new model call is made (or it fails)
  const keepAi = (): NewTask[] =>
    listTasks(dealId)
      .filter((t) => t.source === "ai")
      .map((t) => ({ kind: t.kind, title: t.title, description: t.description, dueDate: t.dueDate, hard: t.hard, responsible: t.responsible, docType: t.docType, source: "ai" as const, dateBasis: t.dateBasis, order: t.order }));
  let aiTasks: NewTask[] = [];
  if (!useAi) {
    aiTasks = keepAi();
  } else {
    try {
      const suggested = await suggestRoadmapTasks({
        terms,
        baseTasks: base.map((b) => ({ kind: b.kind, title: b.title, dueDate: b.dueDate })),
        today: t0,
        lang: deal.reportLanguage,
      });
      aiTasks = validateAiTasks(suggested, terms.expiryDate, base);
    } catch {
      aiTasks = keepAi();
    }
  }

  const next: NewTask[] = [...base.map((b, i) => ({ ...b, source: "rules" as const, order: b.order ?? i })), ...aiTasks];
  return mergeTasks(deal, next);
}

function validateAiTasks(
  list: Array<Pick<RoadmapTask, "kind" | "title" | "description" | "dueDate" | "responsible" | "docType">>,
  expiry: string | null,
  base: NewTask[],
): NewTask[] {
  if (!Array.isArray(list)) return [];
  const baseTitles = new Set(base.map((b) => b.title.trim().toLowerCase()));
  const out: NewTask[] = [];
  list.slice(0, 12).forEach((t, i) => {
    if (!t || typeof t.title !== "string" || !t.title.trim()) return;
    const title = t.title.trim().slice(0, 200);
    if (baseTitles.has(title.toLowerCase())) return;
    const due: string | null = t.dueDate ?? null;
    if (due !== null && !isIsoDate(due)) return;
    if (due && expiry && due > expiry) return;
    out.push({
      kind: KINDS.includes(t.kind) ? t.kind : "custom",
      title,
      description: typeof t.description === "string" ? t.description.slice(0, 1000) : null,
      dueDate: due,
      hard: false,
      responsible: t.responsible && RESPONSIBLE.includes(t.responsible) ? t.responsible : null,
      docType: t.docType && DOC_TYPES.includes(t.docType) ? t.docType : null,
      source: "ai",
      dateBasis: null,
      order: 100 + i,
    });
  });
  return out;
}

function mergeTasks(deal: Deal, next: NewTask[]): RoadmapTask[] {
  const existing = listTasks(deal.id).filter((t) => t.source !== "user");
  const byKey = new Map<string, RoadmapTask[]>();
  for (const t of existing) {
    const k = matchKey(t);
    byKey.set(k, [...(byKey.get(k) ?? []), t]);
  }
  const kept = new Set<string>();
  for (const n of next) {
    const k = matchKey({ kind: n.kind, docType: n.docType, title: n.title, source: n.source });
    const match = byKey.get(k)?.shift();
    if (match) {
      kept.add(match.id);
      // user's status wins; only an engine "done" (e.g. the document is now uploaded) upgrades an untouched "todo"
      const upgrade = n.status === "done" && match.status === "todo";
      updateTask(match.id, {
        ...(upgrade ? { status: "done" as const, completedAt: new Date().toISOString() } : {}),
        kind: n.kind,
        title: n.title,
        description: n.description ?? null,
        dueDate: n.dueDate ?? null,
        hard: !!n.hard,
        responsible: n.responsible ?? null,
        docType: n.docType ?? null,
        source: n.source,
        dateBasis: n.dateBasis ?? null,
        order: n.order,
      });
    } else {
      const status = n.status ?? "todo";
      const t = insertTask({
        dealId: deal.id,
        kind: n.kind,
        title: n.title,
        description: n.description ?? null,
        dueDate: n.dueDate ?? null,
        hard: !!n.hard,
        status,
        responsible: n.responsible ?? null,
        docType: n.docType ?? null,
        source: n.source,
        dateBasis: n.dateBasis ?? null,
        order: n.order,
        completedAt: status === "done" ? new Date().toISOString() : null,
      });
      kept.add(t.id);
    }
  }
  for (const t of existing) if (!kept.has(t.id)) deleteTask(t.id);
  return listTasks(deal.id);
}
