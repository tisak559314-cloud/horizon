import { aiStatus } from "@/lib/ai";
import { diffDays, isValidIso } from "@/lib/engine";
import type { Deal, DealDetail, DealSummary } from "@/lib/types";
import { listDeals } from "../repos/deals";
import { listDocs } from "../repos/documents";
import { listDrafts } from "../repos/drafts";
import { latestDoneRun, latestRun } from "../repos/runs";
import { listTasks } from "../repos/tasks";
import { today } from "../util";
import { deadlinesFor, lcState } from "./context";

type Due = NonNullable<DealSummary["nextDeadline"]>;

export function dealSummary(deal: Deal): DealSummary {
  const tasks = listTasks(deal.id);
  const t0 = today();
  // A stored date that is not a real calendar date (written before DateZ checked it) is skipped, never thrown on.
  const open = tasks
    .filter((t): t is typeof t & { dueDate: string } => t.status !== "done" && isValidIso(t.dueDate))
    .sort((a, b) => (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0));
  const due = (t: (typeof open)[number]): Due => ({ title: t.title, date: t.dueDate, daysLeft: diffDays(t0, t.dueDate), hard: t.hard });
  const overdue = open.filter((t) => t.dueDate < t0);
  const upcoming = open.find((t) => t.dueDate >= t0) ?? open[0] ?? null;
  const run = latestDoneRun(deal.id);
  const docs = listDocs(deal.id).filter((d) => !d.superseded && d.docType !== "LC" && d.docType !== "LC_AMENDMENT");
  return {
    ...deal,
    nextDeadline: upcoming ? due(upcoming) : null,
    overdueCount: overdue.length,
    oldestOverdue: overdue[0] ? due(overdue[0]) : null,
    openFindings: run?.result ? run.result.findings.filter((f) => f.status === "discrepancy" || f.status === "needs_review").length : 0,
    documentsCount: docs.length,
    lastRunAt: run?.createdAt ?? null,
    progress: { done: tasks.filter((t) => t.status === "done").length, total: tasks.length },
  };
}

/** The card of a deal whose summary could not be computed: the deal itself, no derived numbers. */
export function fallbackSummary(deal: Deal): DealSummary {
  return {
    ...deal,
    nextDeadline: null,
    overdueCount: 0,
    oldestOverdue: null,
    openFindings: 0,
    documentsCount: 0,
    lastRunAt: null,
    progress: { done: 0, total: 0 },
  };
}

/** One broken deal (bad row, half-deleted, unparsable run) must not take the whole list down: log it, show the deal plain. */
export function listDealSummaries(orgId: string, summarize: (d: Deal) => DealSummary = dealSummary): DealSummary[] {
  return listDeals(orgId).map((d) => {
    try {
      return summarize(d);
    } catch (err) {
      const name = err instanceof Error ? err.name : "Error";
      const msg = err instanceof Error ? err.message.slice(0, 200) : String(err).slice(0, 200);
      console.error(`[aniq] deal summary failed for ${d.id}: ${name}: ${msg}`);
      return fallbackSummary(d);
    }
  });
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
