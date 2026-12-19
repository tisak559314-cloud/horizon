import type { CheckRun, Deal, DraftDocument, Fact, LcAmendment, RoadmapTask, User } from "@/lib/types";
import { requireDeal } from "./auth";
import { notFound } from "./http";
import { getDocInternal, getFact, type DocInternal } from "./repos/documents";
import { getDraft } from "./repos/drafts";
import { getAmendment } from "./repos/lc";
import { getRun } from "./repos/runs";
import { getTask } from "./repos/tasks";
import { getDeal } from "./repos/deals";

/**
 * Tenant-isolated loaders. Anything that belongs to another org returns exactly the same 404 as a missing
 * entity, and the message never contains names or filenames.
 */
function dealOf(user: User, dealId: string): Deal {
  return requireDeal(user, dealId);
}

export function requireDoc(user: User, versionId: string): DocInternal & { deal: Deal } {
  const d = getDocInternal(versionId);
  if (!d || d.orgId !== user.orgId) throw notFound("Документ не найден");
  const deal = getDeal(d.doc.dealId);
  if (!deal || deal.orgId !== user.orgId) throw notFound("Документ не найден");
  return { ...d, deal };
}

export function requireFact(user: User, factId: string): { fact: Fact; doc: DocInternal; deal: Deal } {
  const fact = getFact(factId);
  if (!fact) throw notFound("Поле не найдено");
  try {
    const d = requireDoc(user, fact.documentVersionId);
    return { fact, doc: d, deal: d.deal };
  } catch {
    throw notFound("Поле не найдено");
  }
}

export function requireAmendment(user: User, id: string): { amendment: LcAmendment; deal: Deal } {
  const a = getAmendment(id);
  if (!a) throw notFound("Изменение не найдено");
  const deal = getDeal(a.dealId);
  if (!deal || deal.orgId !== user.orgId) throw notFound("Изменение не найдено");
  return { amendment: a, deal };
}

export function requireRun(user: User, id: string): { run: CheckRun; deal: Deal } {
  const r = getRun(id);
  if (!r) throw notFound("Проверка не найдена");
  const deal = getDeal(r.dealId);
  if (!deal || deal.orgId !== user.orgId) throw notFound("Проверка не найдена");
  return { run: r, deal };
}

export function requireTask(user: User, id: string): { task: RoadmapTask; deal: Deal } {
  const t = getTask(id);
  if (!t) throw notFound("Задача не найдена");
  const deal = getDeal(t.dealId);
  if (!deal || deal.orgId !== user.orgId) throw notFound("Задача не найдена");
  return { task: t, deal };
}

export function requireDraft(user: User, id: string): { draft: DraftDocument; deal: Deal } {
  const d = getDraft(id);
  if (!d) throw notFound("Черновик не найден");
  const deal = getDeal(d.dealId);
  if (!deal || deal.orgId !== user.orgId) throw notFound("Черновик не найден");
  return { draft: d, deal };
}

export { dealOf };
