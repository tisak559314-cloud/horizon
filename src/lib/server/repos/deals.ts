import type { BankRole, Deal, DealMode, Lang, TransportMode } from "@/lib/types";
import { getDb } from "../db";
import { newId, nowIso } from "../util";
import { deleteNotificationsOfDeal } from "./notifications";

type DealRow = {
  id: string;
  org_id: string;
  title: string;
  title_auto: number;
  mode: DealMode;
  lc_number: string | null;
  report_language: Lang;
  transport_mode: TransportMode;
  bank_name: string | null;
  bank_role: BankRole;
  planned_presentation_date: string | null;
  planned_shipment_date: string | null;
  timezone: string;
  created_at: string;
  created_by: string | null;
};

function toDeal(r: DealRow): Deal {
  return {
    id: r.id,
    orgId: r.org_id,
    title: r.title,
    mode: r.mode,
    lcNumber: r.lc_number,
    reportLanguage: r.report_language,
    transportMode: r.transport_mode,
    bankName: r.bank_name,
    bankRole: r.bank_role,
    plannedPresentationDate: r.planned_presentation_date,
    plannedShipmentDate: r.planned_shipment_date,
    timezone: r.timezone,
    createdAt: r.created_at,
    createdBy: r.created_by,
  };
}

export function getDeal(id: string): Deal | null {
  const r = getDb().prepare("SELECT * FROM deals WHERE id = ?").get(id) as DealRow | undefined;
  return r ? toDeal(r) : null;
}

export function isTitleAuto(id: string): boolean {
  const r = getDb().prepare("SELECT title_auto FROM deals WHERE id = ?").get(id) as { title_auto: number } | undefined;
  return !!r?.title_auto;
}

export function listDeals(orgId: string): Deal[] {
  return (getDb().prepare("SELECT * FROM deals WHERE org_id = ? ORDER BY created_at DESC").all(orgId) as DealRow[]).map(toDeal);
}

export function listAllDeals(): Deal[] {
  return (getDb().prepare("SELECT * FROM deals ORDER BY created_at").all() as DealRow[]).map(toDeal);
}

export function insertDeal(
  d: Omit<Deal, "id" | "createdAt" | "timezone"> & { titleAuto?: boolean; timezone?: string },
): Deal {
  const id = newId("deal_");
  getDb()
    .prepare(
      `INSERT INTO deals (id, org_id, title, title_auto, mode, lc_number, report_language, transport_mode, bank_name, bank_role,
        planned_presentation_date, planned_shipment_date, timezone, created_at, created_by)
       VALUES (@id, @orgId, @title, @titleAuto, @mode, @lcNumber, @reportLanguage, @transportMode, @bankName, @bankRole,
        @plannedPresentationDate, @plannedShipmentDate, @timezone, @createdAt, @createdBy)`,
    )
    .run({
      id,
      orgId: d.orgId,
      title: d.title,
      titleAuto: d.titleAuto ? 1 : 0,
      mode: d.mode,
      lcNumber: d.lcNumber,
      reportLanguage: d.reportLanguage,
      transportMode: d.transportMode,
      bankName: d.bankName,
      bankRole: d.bankRole,
      plannedPresentationDate: d.plannedPresentationDate,
      plannedShipmentDate: d.plannedShipmentDate,
      timezone: d.timezone ?? "Asia/Tashkent",
      createdAt: nowIso(),
      createdBy: d.createdBy,
    });
  return getDeal(id)!;
}

const COLS: Record<string, string> = {
  title: "title",
  mode: "mode",
  lcNumber: "lc_number",
  reportLanguage: "report_language",
  transportMode: "transport_mode",
  bankName: "bank_name",
  bankRole: "bank_role",
  plannedPresentationDate: "planned_presentation_date",
  plannedShipmentDate: "planned_shipment_date",
};

export function updateDeal(id: string, patch: Partial<Deal> & { titleAuto?: boolean }): Deal {
  const sets: string[] = [];
  const vals: unknown[] = [];
  for (const [k, col] of Object.entries(COLS)) {
    if (k in patch && (patch as Record<string, unknown>)[k] !== undefined) {
      sets.push(`${col} = ?`);
      vals.push((patch as Record<string, unknown>)[k]);
    }
  }
  if (patch.titleAuto !== undefined) {
    sets.push("title_auto = ?");
    vals.push(patch.titleAuto ? 1 : 0);
  }
  if (sets.length) getDb().prepare(`UPDATE deals SET ${sets.join(", ")} WHERE id = ?`).run(...vals, id);
  return getDeal(id)!;
}

/** Deletes the deal with its notifications in one transaction (child tables cascade; notifications too since migration 2). */
export function deleteDeal(id: string): void {
  const db = getDb();
  db.transaction(() => {
    deleteNotificationsOfDeal(id);
    db.prepare("DELETE FROM deals WHERE id = ?").run(id);
  })();
}
