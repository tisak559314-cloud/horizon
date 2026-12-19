import type { AmendmentStatus, LcAmendment, LcTerms, LcVersion } from "@/lib/types";
import { getDb } from "../db";
import { fromJson, newId, nowIso } from "../util";

type LcRow = {
  id: string;
  deal_id: string;
  document_version_id: string | null;
  terms: string;
  confirmed: number;
  confirmed_by: string | null;
  seq: number;
  created_at: string;
};

function toLc(r: LcRow): LcVersion {
  return {
    id: r.id,
    dealId: r.deal_id,
    documentVersionId: r.document_version_id,
    terms: fromJson<LcTerms>(r.terms, null as unknown as LcTerms),
    confirmed: !!r.confirmed,
    confirmedBy: r.confirmed_by,
    createdAt: r.created_at,
  };
}

export function latestLc(dealId: string): LcVersion | null {
  const r = getDb().prepare("SELECT * FROM lc_versions WHERE deal_id = ? ORDER BY seq DESC LIMIT 1").get(dealId) as LcRow | undefined;
  return r ? toLc(r) : null;
}

export function getLc(id: string): LcVersion | null {
  const r = getDb().prepare("SELECT * FROM lc_versions WHERE id = ?").get(id) as LcRow | undefined;
  return r ? toLc(r) : null;
}

export function insertLc(v: Omit<LcVersion, "id" | "createdAt">): LcVersion {
  const db = getDb();
  const id = newId("lc_");
  const seq = (db.prepare("SELECT COALESCE(MAX(seq), 0) + 1 AS s FROM lc_versions WHERE deal_id = ?").get(v.dealId) as { s: number }).s;
  db.prepare(
    "INSERT INTO lc_versions (id, deal_id, document_version_id, terms, confirmed, confirmed_by, seq, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
  ).run(id, v.dealId, v.documentVersionId, JSON.stringify(v.terms), v.confirmed ? 1 : 0, v.confirmedBy, seq, nowIso());
  return getLc(id)!;
}

export function deleteLcByDocument(documentVersionId: string): number {
  return getDb().prepare("DELETE FROM lc_versions WHERE document_version_id = ?").run(documentVersionId).changes;
}

/* ───────────── amendments ───────────── */

type AmRow = {
  id: string;
  deal_id: string;
  number: number;
  date: string | null;
  status: AmendmentStatus;
  text: string;
  changes: string;
  document_version_id: string | null;
  created_at: string;
};

function toAm(r: AmRow): LcAmendment {
  return {
    id: r.id,
    dealId: r.deal_id,
    number: r.number,
    date: r.date,
    status: r.status,
    text: r.text,
    changes: fromJson<LcAmendment["changes"]>(r.changes, {}),
    documentVersionId: r.document_version_id,
    createdAt: r.created_at,
  };
}

export function listAmendments(dealId: string): LcAmendment[] {
  return (getDb().prepare("SELECT * FROM amendments WHERE deal_id = ? ORDER BY number, created_at").all(dealId) as AmRow[]).map(toAm);
}

export function getAmendment(id: string): LcAmendment | null {
  const r = getDb().prepare("SELECT * FROM amendments WHERE id = ?").get(id) as AmRow | undefined;
  return r ? toAm(r) : null;
}

export function nextAmendmentNumber(dealId: string): number {
  return (getDb().prepare("SELECT COALESCE(MAX(number), 0) + 1 AS n FROM amendments WHERE deal_id = ?").get(dealId) as { n: number }).n;
}

export function insertAmendment(a: Omit<LcAmendment, "id" | "createdAt">): LcAmendment {
  const id = newId("amd_");
  getDb()
    .prepare(
      "INSERT INTO amendments (id, deal_id, number, date, status, text, changes, document_version_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .run(id, a.dealId, a.number, a.date, a.status, a.text, JSON.stringify(a.changes ?? {}), a.documentVersionId, nowIso());
  return getAmendment(id)!;
}

export function setAmendmentStatus(id: string, status: AmendmentStatus): LcAmendment {
  getDb().prepare("UPDATE amendments SET status = ? WHERE id = ?").run(status, id);
  return getAmendment(id)!;
}

export function deleteAmendmentsByDocument(documentVersionId: string): number {
  return getDb().prepare("DELETE FROM amendments WHERE document_version_id = ?").run(documentVersionId).changes;
}
