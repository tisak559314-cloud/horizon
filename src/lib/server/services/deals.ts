import { aiStatus } from "@/lib/ai";
import { diffDays } from "@/lib/engine";
import type { Deal, DealDetail, DealSummary } from "@/lib/types";
import { listDeals } from "../repos/deals";
import { listDocs } from "../repos/documents";
import { listDrafts } from "../repos/drafts";
import { latestDoneRun, latestRun } from "../repos/runs";
import { listTasks } from "../repos/tasks";
import { today } from "../util";
import { deadlinesFor, lcState } from "./context";

export function dealSummary(deal: Deal): DealSummary {
  const tasks = listTasks(deal.id);
  const t0 = today();
  const open = tasks.filter((t) => t.status !== "done" && t.dueDate).sort((a, b) => (a.dueDate! < b.dueDate! ? -1 : 1));
  const upcoming = open.find((t) => t.dueDate! >= t0) ?? open[0] ?? null;
  const run = latestDoneRun(deal.id);
  const docs = listDocs(deal.id).filter((d) => !d.superseded && d.docType !== "LC" && d.docType !== "LC_AMENDMENT");
  return {
    ...deal,
    nextDeadline: upcoming
      ? { title: upcoming.title, date: upcoming.dueDate!, daysLeft: diffDays(t0, upcoming.dueDate!), hard: upcoming.hard }
      : null,
    openFindings: run?.result ? run.result.findings.filter((f) => f.status === "discrepancy" || f.status === "needs_review").length : 0,
    documentsCount: docs.length,
    lastRunAt: run?.createdAt ?? null,
    progress: { done: tasks.filter((t) => t.status === "done").length, total: tasks.length },
  };
}

export function listDealSummaries(orgId: string): DealSummary[] {
  return listDeals(orgId).map(dealSummary);
}

export function dealDetail(deal: Deal): DealDetail {
  const { lc, amendments, terms } = lcState(deal.id);
  return {
    deal,
    lc,
    effectiveTerms: terms,
    amendments,
    documents: listDocs(deal.id),
    tasks: listTasks(deal.id),
    deadlines: deadlinesFor(deal, terms),
    latestRun: latestRun(deal.id),
    drafts: listDrafts(deal.id),
    ai: aiStatus(),
  };
}
