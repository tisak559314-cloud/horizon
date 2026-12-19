import type { AiSummary, CheckResult, CheckRun, RunStatus } from "@/lib/types";
import { getDb } from "../db";
import { fromJson, newId, nowIso } from "../util";

type RunRow = {
  id: string;
  deal_id: string;
  seq: number;
  idempotency_key: string | null;
  input_version_ids: string;
  lc_version_id: string | null;
  rules_version: string;
  status: RunStatus;
  error: string | null;
  result: string | null;
  ai_summary: string | null;
  stale: number;
  created_at: string;
  created_by: string | null;
};

function toRun(r: RunRow): CheckRun {
  return {
    id: r.id,
    dealId: r.deal_id,
    idempotencyKey: r.idempotency_key,
    inputVersionIds: fromJson<string[]>(r.input_version_ids, []),
    lcVersionId: r.lc_version_id,
    rulesVersion: r.rules_version,
    status: r.status,
    error: r.error,
    result: fromJson<CheckResult | null>(r.result, null),
    aiSummary: fromJson<AiSummary | null>(r.ai_summary, null),
    stale: !!r.stale,
    createdAt: r.created_at,
    createdBy: r.created_by,
  };
}

export function getRun(id: string): CheckRun | null {
  const r = getDb().prepare("SELECT * FROM check_runs WHERE id = ?").get(id) as RunRow | undefined;
  return r ? toRun(r) : null;
}

export function getRunByKey(dealId: string, key: string): CheckRun | null {
  const r = getDb().prepare("SELECT * FROM check_runs WHERE deal_id = ? AND idempotency_key = ?").get(dealId, key) as RunRow | undefined;
  return r ? toRun(r) : null;
}

/** Newest first. */
export function listRuns(dealId: string): CheckRun[] {
  return (getDb().prepare("SELECT * FROM check_runs WHERE deal_id = ? ORDER BY seq DESC").all(dealId) as RunRow[]).map(toRun);
}

export function latestRun(dealId: string): CheckRun | null {
  const r = getDb().prepare("SELECT * FROM check_runs WHERE deal_id = ? ORDER BY seq DESC LIMIT 1").get(dealId) as RunRow | undefined;
  return r ? toRun(r) : null;
}

/** Latest finished run of a deal. */
export function latestDoneRun(dealId: string): CheckRun | null {
  const r = getDb()
    .prepare("SELECT * FROM check_runs WHERE deal_id = ? AND status = 'done' ORDER BY seq DESC LIMIT 1")
    .get(dealId) as RunRow | undefined;
  return r ? toRun(r) : null;
}

/** The finished run created right before `run` in the same deal. */
export function previousDoneRun(run: CheckRun): CheckRun | null {
  const db = getDb();
  const seq = (db.prepare("SELECT seq FROM check_runs WHERE id = ?").get(run.id) as { seq: number } | undefined)?.seq;
  if (seq === undefined) return null;
  const r = db
    .prepare("SELECT * FROM check_runs WHERE deal_id = ? AND seq < ? AND status = 'done' ORDER BY seq DESC LIMIT 1")
    .get(run.dealId, seq) as RunRow | undefined;
  return r ? toRun(r) : null;
}

export function insertRun(r: Pick<CheckRun, "dealId" | "idempotencyKey" | "inputVersionIds" | "lcVersionId" | "rulesVersion" | "status" | "createdBy">): CheckRun {
  const db = getDb();
  const id = newId("run_");
  const seq = (db.prepare("SELECT COALESCE(MAX(seq), 0) + 1 AS s FROM check_runs WHERE deal_id = ?").get(r.dealId) as { s: number }).s;
  db.prepare(
    `INSERT INTO check_runs (id, deal_id, seq, idempotency_key, input_version_ids, lc_version_id, rules_version, status, error, result, ai_summary, stale, created_at, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, 0, ?, ?)`,
  ).run(id, r.dealId, seq, r.idempotencyKey, JSON.stringify(r.inputVersionIds), r.lcVersionId, r.rulesVersion, r.status, nowIso(), r.createdBy);
  return getRun(id)!;
}

export function finishRun(id: string, patch: { status: RunStatus; result?: CheckResult | null; aiSummary?: AiSummary | null; error?: string | null }): CheckRun {
  getDb()
    .prepare("UPDATE check_runs SET status = ?, result = ?, ai_summary = ?, error = ? WHERE id = ?")
    .run(patch.status, JSON.stringify(patch.result ?? null), JSON.stringify(patch.aiSummary ?? null), patch.error ?? null, id);
  return getRun(id)!;
}

export function markRunsStale(dealId: string, exceptId?: string): void {
  if (exceptId) getDb().prepare("UPDATE check_runs SET stale = 1 WHERE deal_id = ? AND id <> ?").run(dealId, exceptId);
  else getDb().prepare("UPDATE check_runs SET stale = 1 WHERE deal_id = ?").run(dealId);
}

export function countRuns(dealId: string): number {
  return (getDb().prepare("SELECT COUNT(*) AS n FROM check_runs WHERE deal_id = ?").get(dealId) as { n: number }).n;
}
