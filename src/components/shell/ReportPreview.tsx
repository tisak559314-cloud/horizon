"use client";
import { useT } from "@/lib/i18n";
import { StatusPill } from "@/components/ui/StatusPill";

/**
 * What the check really shows, on the demo deal LC-2026-001 (the PDF scenario): the amount and the buyer match,
 * the packing list says 99 pcs per carton where the LC implies 100. Product instead of a picture.
 */
export function ReportPreview() {
  const t = useT();
  const rows: Array<{ k: string; v: string; status: "ok" | "discrepancy" }> = [
    { k: t("landing.preview.amount"), v: "USD 500 000", status: "ok" },
    { k: t("landing.preview.pcs"), v: "99 ≠ 100", status: "discrepancy" },
    { k: t("landing.preview.buyer"), v: "Berlin Fashion GmbH", status: "ok" },
  ];
  return (
    <div className="report-preview" aria-hidden="true">
      <div className="report-preview-head">
        <span className="font-display text-[0.8rem] font-bold tracking-[-0.01em]">LC-2026-001</span>
        <span className="badge badge-bad">{t("landing.preview.open")}</span>
      </div>
      <ul className="m-0 grid list-none p-0">
        {rows.map((r) => (
          <li key={r.k} className="report-preview-row">
            <span className="min-w-0 text-[0.86rem] text-ink-3">{r.k}</span>
            <span className="min-w-0 truncate text-[0.92rem] font-bold tabular-nums">{r.v}</span>
            <StatusPill status={r.status} />
          </li>
        ))}
      </ul>
    </div>
  );
}

