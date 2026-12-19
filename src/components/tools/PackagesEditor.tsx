"use client";
/**
 * Packing rows editor (cartons × pcs per carton, optional weights) with a LIVE total compared to the LC quantity.
 * Never corrects a number: 1 000 × 99 = 99 000 is shown in red next to the LC's 100 000.
 */
import type { ReactNode } from "react";
import type { Qualifier } from "@/lib/types";
import { useI18n } from "@/lib/i18n";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Input } from "@/components/ui/Field";
import { cx } from "@/components/ui/utils";
import { emptyPackageRow, mul, num, packagesTotals, parseNum, type PackageRowInput } from "./format";

export type PackageRow = PackageRowInput & { id: number };

export interface PackagesEditorProps {
  rows: PackageRow[];
  onChange: (rows: PackageRow[]) => void;
  newId: () => number;
  lcQuantity: number | null;
  lcQualifier: Qualifier;
  lcTolerancePct: { plus: number; minus: number } | null;
  unit: string;
  /** Submit was blocked because no row is filled: mark the first row red (focus lands there). */
  missing?: boolean;
}

/** Input with a caption on phones (on wider screens the column header row names it). */
function Cell({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <div className={cx("grid min-w-0 content-start gap-1", className)}>
      <span className="text-xs font-semibold text-ink-3 md:hidden" aria-hidden="true">
        {label}
      </span>
      {children}
    </div>
  );
}

/** Tolerance that applies to the LC quantity: explicit ±% or "about" (UCP 600 art. 30(a): ±10%). */
export function quantityTolerance(q: Qualifier, tol: { plus: number; minus: number } | null): { plus: number; minus: number } | null {
  if (tol) return tol;
  if (q === "about") return { plus: 10, minus: 10 };
  return null;
}

export function PackagesEditor({ rows, onChange, newId, lcQuantity, lcQualifier, lcTolerancePct, unit, missing }: PackagesEditorProps) {
  const { t, lang } = useI18n();
  const totals = packagesTotals(rows);
  const upd = (id: number, k: keyof PackageRowInput, v: string) => onChange(rows.map((r) => (r.id === id ? { ...r, [k]: v } : r)));

  const diff = lcQuantity !== null && totals.complete > 0 ? totals.quantity - lcQuantity : null;
  const tol = quantityTolerance(lcQualifier, lcTolerancePct);
  const withinTol =
    diff !== null && diff !== 0 && tol !== null && lcQuantity !== null
      ? (diff > 0 ? diff <= (lcQuantity * tol.plus) / 100 : -diff <= (lcQuantity * tol.minus) / 100)
      : false;

  return (
    <div className="grid gap-3">
      <div className="hidden grid-cols-[minmax(0,1fr)_96px_110px_104px_104px] gap-2 px-1 text-xs font-semibold text-ink-3 md:grid" aria-hidden="true">
        <span>{t("tools.pk.description")}</span>
        <span>{t("tools.pk.cartons")}</span>
        <span>{t("tools.pk.pcs")}</span>
        <span>{t("tools.pk.net")}</span>
        <span>{t("tools.pk.gross")}</span>
      </div>
      <ol className="m-0 grid list-none gap-3 p-0">
        {rows.map((r, i) => {
          const c = parseNum(r.cartons);
          const p = parseNum(r.pcsPerCarton);
          const partial = (r.cartons.trim() || r.pcsPerCarton.trim()) && (c === null || p === null);
          const empty = missing && i === 0;
          return (
            <li key={r.id} className="grid gap-2 rounded-card border border-line bg-white p-3 md:border-0 md:bg-transparent md:p-0">
              <div className="grid grid-cols-2 gap-x-2 gap-y-3 md:grid-cols-[minmax(0,1fr)_96px_110px_104px_104px] md:gap-y-2">
                <Cell label={t("tools.pk.description")} className="col-span-2 md:col-span-1">
                  <Input aria-label={t("tools.pk.descriptionN", { n: i + 1 })} placeholder={t("tools.pk.descriptionPh")} value={r.description} onChange={(e) => upd(r.id, "description", e.target.value)} />
                </Cell>
                <Cell label={t("tools.pk.cartons")}>
                  <Input
                    inputMode="numeric"
                    aria-label={t("tools.pk.cartonsN", { n: i + 1 })}
                    aria-invalid={(partial || empty) && c === null ? true : undefined}
                    placeholder={t("tools.pk.cartonsPh")}
                    value={r.cartons}
                    onChange={(e) => upd(r.id, "cartons", e.target.value)}
                  />
                </Cell>
                <Cell label={t("tools.pk.pcs")}>
                  <Input
                    inputMode="numeric"
                    aria-label={t("tools.pk.pcsN", { n: i + 1 })}
                    aria-invalid={(partial || empty) && p === null ? true : undefined}
                    placeholder={t("tools.pk.pcsPh")}
                    value={r.pcsPerCarton}
                    onChange={(e) => upd(r.id, "pcsPerCarton", e.target.value)}
                  />
                </Cell>
                <Cell label={t("tools.pk.net")}>
                  <Input inputMode="decimal" aria-label={t("tools.pk.netN", { n: i + 1 })} placeholder={t("tools.pk.netPh")} value={r.netWeightKg} onChange={(e) => upd(r.id, "netWeightKg", e.target.value)} />
                </Cell>
                <Cell label={t("tools.pk.gross")}>
                  <Input inputMode="decimal" aria-label={t("tools.pk.grossN", { n: i + 1 })} placeholder={t("tools.pk.grossPh")} value={r.grossWeightKg} onChange={(e) => upd(r.id, "grossWeightKg", e.target.value)} />
                </Cell>
              </div>
              <div className="flex min-h-10 items-center justify-between gap-3 text-sm">
                <span className={cx("tabular-nums", c !== null && p !== null ? "font-semibold" : "text-ink-3")}>
                  {c !== null && p !== null
                    ? `${num(c, lang)} × ${num(p, lang)} = ${num(mul(c, p, 6), lang)} ${unit}`
                    : partial
                      ? t("tools.pk.rowIncomplete")
                      : t("tools.pk.rowEmpty")}
                </span>
                {rows.length > 1 ? (
                  <Button size="s" variant="ghost" icon="trash" onClick={() => onChange(rows.filter((x) => x.id !== r.id))} aria-label={t("tools.pk.removeN", { n: i + 1 })}>
                    <span className="hide-phone">{t("tools.pk.remove")}</span>
                  </Button>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>
      <div>
        <Button size="s" variant="white" icon="plus" onClick={() => onChange([...rows, { ...emptyPackageRow(), id: newId() }])}>
          {t("tools.pk.add")}
        </Button>
      </div>

      {/* live total vs LC */}
      <div className={cx("grid gap-2 rounded-card border-[1.5px] p-4", totals.complete === 0 ? "border-dashed border-ink/25" : "border-ink bg-white")} aria-live="polite">
        {totals.complete === 0 ? (
          <p className="m-0 text-sm text-ink-3">{t("tools.pk.totalEmpty")}</p>
        ) : (
          <>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-semibold">{t("tools.pk.total")}</span>
              <span className="num text-xl">
                {num(totals.cartons, lang)} CTN · {num(totals.quantity, lang)} {unit}
              </span>
            </div>
            {lcQuantity === null ? (
              <p className="m-0 text-sm text-ink-3">{t("tools.pk.noLcQty")}</p>
            ) : diff === 0 ? (
              <p className="m-0 flex items-center gap-2 rounded-field bg-mint-soft px-3 py-2 text-sm font-semibold text-mint-ink">
                <Icon name="check" size={16} />
                {t("tools.pk.equal", { q: `${num(lcQuantity, lang)} ${unit}` })}
              </p>
            ) : (
              <p className={cx("m-0 flex items-start gap-2 rounded-field px-3 py-2 text-sm font-semibold", withinTol ? "bg-amber-soft text-amber-ink" : "bg-red-soft text-red-ink")}>
                <Icon name="alert" size={16} />
                <span>
                  {diff! < 0
                    ? t("tools.pk.less", { d: `${num(-diff!, lang)} ${unit}`, q: `${num(lcQuantity, lang)} ${unit}` })
                    : t("tools.pk.more", { d: `${num(diff!, lang)} ${unit}`, q: `${num(lcQuantity, lang)} ${unit}` })}{" "}
                  {withinTol && tol ? t("tools.pk.withinTol", { plus: tol.plus, minus: tol.minus }) : t("tools.pk.noFix")}
                </span>
              </p>
            )}
            {totals.net !== null || totals.gross !== null ? (
              <p className="m-0 text-sm text-ink-2 tabular-nums">
                {t("tools.pk.weights", { net: totals.net !== null ? num(totals.net, lang) : "—", gross: totals.gross !== null ? num(totals.gross, lang) : "—" })}
              </p>
            ) : null}
          </>
        )}
        {totals.incomplete > 0 ? <p className="m-0 text-sm font-semibold text-amber-ink">{t("tools.pk.incomplete", { n: totals.incomplete })}</p> : null}
      </div>
    </div>
  );
}
