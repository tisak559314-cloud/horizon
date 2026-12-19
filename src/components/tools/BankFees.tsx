"use client";
/**
 * Bank fee estimate for a deal (GET /api/deals/:id/fees → BankFeeEstimate[]), spec p.9.
 * One large card for what an error costs (the discrepancy fee); the bank's other charges are listed compactly as
 * reference lines. Cards are titled by meaning; the tariff item is a small meta line. Amounts: number + currency code.
 */
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api-client";
import { useI18n } from "@/lib/i18n";
import type { BankFeeEstimate, BankRole, Lang } from "@/lib/types";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Icon } from "@/components/ui/Icon";
import { Skeleton } from "@/components/ui/Spinner";
import { cx } from "@/components/ui/utils";
import { codeAfter, money } from "./format";

type Kind = "discrepancy" | "advising" | "examination";
const KIND: Record<string, Kind> = {
  "KDB 9.2.10": "discrepancy",
  "KDB 9.2.1": "advising",
  "KDB 9.2.3": "examination",
  "Trustbank 2.2.3": "examination",
  "—": "discrepancy",
};

/** Engine formulas mix "сум", "$150" and "500,00 USD" — show them in the app's money style. */
export function feeFormula(s: string): string {
  return codeAfter(s.replace(/ (сум|so['ʻ’]m)(?!\p{L})/gu, " UZS"))
    .replace(/(\d)[,.]00(?=\s|$|;)/g, "$1")
    .replace(/(\d)[ \u00a0](?=(UZS|USD|EUR)\b)/g, "$1\u00a0")
    // digit groups never split across lines: «1 320 000 UZS» stays whole
    .replace(/(\d)[ \u202f](?=\d{3}(?!\d))/g, "$1\u00a0");
}

function feeTitle(e: BankFeeEstimate, t: (k: string) => string): string {
  const k = KIND[e.tariffItem];
  return k ? t(`tools.fees.kind.${k}`) : e.tariffItem;
}

function feeMeta(e: BankFeeEstimate, t: (k: string, v?: Record<string, string | number>) => string): string {
  if (!e.tariffItem || e.tariffItem === "—") return e.bank;
  const code = e.tariffItem.includes(" ") ? e.tariffItem.replace(/^\S+\s+/, "") : e.tariffItem;
  return `${e.bank} · ${t("tools.fees.item", { code })}`;
}

function amounts(e: BankFeeEstimate, lang: Lang): { main: string | null; alt: string | null } {
  const uzs = e.amountUzs !== null ? money(e.amountUzs, "UZS", lang) : null;
  const usd = e.amountUsd !== null ? money(e.amountUsd, "USD", lang) : null;
  return { main: uzs ?? usd, alt: uzs && usd ? usd : null };
}

export type FeesData = { estimates: BankFeeEstimate[]; discrepantDocuments: number };

/** The fee that depends on the user's documents (the one large card), or null. */
export function mainFee(d: FeesData): BankFeeEstimate | null {
  return d.estimates.find((e) => KIND[e.tariffItem] === "discrepancy") ?? d.estimates[0] ?? null;
}

/**
 * `checked` — a check has counted the discrepant documents. Without one the discrepancy formula («3 × 440 000 × 0»)
 * would state a result that does not exist, so only the tariff rule is shown.
 */
export function BankFees({
  dealId,
  bankRole,
  bankName,
  onData,
  checked = true,
}: {
  dealId: string;
  bankRole: BankRole;
  bankName: string | null;
  onData?: (d: FeesData) => void;
  checked?: boolean;
}) {
  const { t, lang } = useI18n();
  const [data, setData] = useState<{ estimates: BankFeeEstimate[]; discrepantDocuments: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refOpen, setRefOpen] = useState(false);

  const load = useCallback(
    () =>
      api<{ estimates: BankFeeEstimate[]; discrepantDocuments: number }>(`/api/deals/${encodeURIComponent(dealId)}/fees`).then(
        (d) => {
          setData(d);
          setError(null);
          onData?.(d);
        },
        (e: unknown) => setError(e instanceof Error ? e.message : t("common.error")),
      ),
    [dealId, t, onData],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const main = data ? mainFee(data) : null;
  const rest = data ? data.estimates.filter((e) => e !== main) : [];

  return (
    <section className="grid min-w-0 scroll-mt-[calc(var(--nav-h)+84px)] gap-4" id="fees" aria-labelledby="fees-h">
      <h2 id="fees-h" className="h4 text-[1.1rem] md:text-[1.2rem]">
        {t("tools.fees.title")}
      </h2>

      {bankRole === "unknown" || !bankName ? (
        <div className="notice notice-warn">
          <Icon name="info" size={18} />
          <span>
            {t("tools.fees.roleUnknown")}{" "}
            <Link className="font-semibold underline" href={`/deals/${encodeURIComponent(dealId)}`}>
              {t("tools.fees.roleLink")}
            </Link>
          </span>
        </div>
      ) : null}

      {error ? (
        <div className="notice notice-bad flex-wrap items-center justify-between" role="alert">
          <span>{error}</span>
          <Button
            size="s"
            icon="refresh"
            onClick={() => {
              setError(null);
              void load();
            }}
          >
            {t("btn.retry")}
          </Button>
        </div>
      ) : null}

      {!data && !error ? (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]" aria-busy="true" role="status" aria-label={t("common.loading")}>
          <div className="card grid content-start gap-4">
            <Skeleton w={220} h={22} />
            <Skeleton w={180} h={12} />
            <Skeleton w="60%" h={38} />
            <Skeleton h={44} />
            <Skeleton w="85%" h={12} />
          </div>
          <div className="card grid content-start gap-4">
            <Skeleton w={240} h={18} />
            {[0, 1].map((i) => (
              <div key={i} className="flex items-center justify-between gap-4">
                <div className="grid flex-1 gap-2">
                  <Skeleton w="55%" h={16} />
                  <Skeleton w="80%" h={12} />
                </div>
                <Skeleton w={110} h={20} />
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {data && main ? (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
          <MainFee e={main} lang={lang} checked={checked} dealId={dealId} />
          {rest.length ? (
            <Card className="grid content-start gap-1" aria-labelledby="fees-ref-h">
              <h3 id="fees-ref-h" className="h4">
                {t("tools.fees.refTitle")}
              </h3>
              <p className="m-0 text-sm text-ink-3">{t("tools.fees.refHint")}</p>
              <ul className="m-0 mt-2 grid list-none gap-0 p-0">
                {rest.map((e, i) => {
                  const a = amounts(e, lang);
                  return (
                    <li key={`${e.tariffItem}-${i}`} className="grid gap-1.5 border-t border-line py-3.5 last:pb-0">
                      <div className="flex items-start justify-between gap-4">
                        <div className="grid min-w-0 gap-0.5">
                          <span className="font-semibold">{feeTitle(e, t)}</span>
                          <span className="text-xs font-semibold text-ink-3">{feeMeta(e, t)}</span>
                        </div>
                        <div className="grid shrink-0 justify-items-end gap-0.5 text-right">
                          <span className="num whitespace-nowrap text-lg">{a.main ?? "—"}</span>
                          {a.alt ? <span className="whitespace-nowrap text-xs font-semibold text-ink-3 tabular-nums">{t("tools.fees.or", { v: a.alt })}</span> : null}
                        </div>
                      </div>
                      {/* the formula only: «справочно, не штраф» is said once, in the card subtitle */}
                      <p className={cx("m-0 text-sm text-ink-3 tabular-nums [overflow-wrap:anywhere]", !refOpen && "max-md:hidden")}>{feeFormula(e.formula)}</p>
                    </li>
                  );
                })}
              </ul>
              <button
                type="button"
                className="-mx-1 mt-1 inline-flex min-h-10 w-fit items-center gap-1.5 rounded-full px-1 text-sm font-semibold text-ink-2 hover:text-ink md:hidden"
                aria-expanded={refOpen}
                onClick={() => setRefOpen((v) => !v)}
              >
                {t(refOpen ? "tools.fees.refLess" : "tools.fees.refMore")}
                <Icon name="chevron-down" size={16} className={cx("transition-transform", refOpen && "rotate-180")} />
              </button>
            </Card>
          ) : null}
        </div>
      ) : null}
      {data ? (
        <p className="m-0 text-xs text-ink-3">
          {t("tools.fees.brv")} {t("tools.fees.foot")}
        </p>
      ) : null}
    </section>
  );
}

/**
 * How the discrepancy fee is calculated. The amount itself stands in the summary strip at the top of the page, so the
 * card leads with the calculation row instead of repeating the big number.
 */
function MainFee({ e, lang, checked, dealId }: { e: BankFeeEstimate; lang: Lang; checked: boolean; dealId: string }) {
  const { t } = useI18n();
  const a = amounts(e, lang);
  if (!checked) {
    return (
      <Card className="grid min-w-0 content-start gap-4">
        <div className="grid min-w-0 gap-1">
          <h3 className="h4 m-0">{t("tools.fees.howTitle")}</h3>
          <span className="text-sm font-semibold text-ink-3">
            {feeTitle(e, t)} · {feeMeta(e, t)}
          </span>
        </div>
        <Link
          href={`/deals/${encodeURIComponent(dealId)}?tab=check`}
          className="flex min-h-12 items-center justify-between gap-3 rounded-field border-[1.5px] border-dashed border-ink/25 px-4 py-3 text-sm font-semibold text-ink-2 hover:border-ink hover:text-ink"
        >
          {t("tools.costs.sumNoRun")}
          <Icon name="arrow-right" size={16} />
        </Link>
        <p className="m-0 text-sm text-ink-2">{e.note}</p>
      </Card>
    );
  }
  return (
    <Card className="grid min-w-0 content-start gap-4">
      <div className="flex items-start justify-between gap-3">
        <div className="grid min-w-0 gap-1">
          <h3 className="h4 m-0">{t("tools.fees.howTitle")}</h3>
          <span className="text-sm font-semibold text-ink-3">
            {feeTitle(e, t)} · {feeMeta(e, t)}
          </span>
        </div>
        {e.conditional ? (
          <Badge tone="warn" className="shrink-0">
            {t("tools.fees.conditional")}
          </Badge>
        ) : null}
      </div>
      <dl className="m-0 grid gap-1 rounded-field bg-bg-2 px-4 py-3.5">
        <dt className="sr-only">{t("tools.fees.calc")}</dt>
        <dd className="m-0 text-[1.05rem] tabular-nums [overflow-wrap:anywhere]">{feeFormula(e.formula)}</dd>
        {a.alt ? <dd className="m-0 text-sm text-ink-3 tabular-nums">{t("tools.fees.or", { v: a.alt })}</dd> : null}
      </dl>
      <p className="m-0 text-sm text-ink-2">{e.note}</p>
    </Card>
  );
}
