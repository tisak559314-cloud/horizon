"use client";
/**
 * /deals/[id]/costs — «Расходы по сделке» inside the deal frame: a two-row summary (what the open discrepancies cost
 * at the bank, what the payment delay costs), then bank fees (GET /api/deals/:id/fees) and the delay calculator
 * prefilled with the LC amount only. Amounts in different currencies are never added together.
 */
import { useState, type MouseEvent } from "react";
import { useI18n } from "@/lib/i18n";
import type { DealDetail } from "@/lib/types";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon } from "@/components/ui/Icon";
import { Skeleton } from "@/components/ui/Spinner";
import { cx } from "@/components/ui/utils";
import { BankFees, mainFee, type FeesData } from "./BankFees";
import { DealToolFrame, ToolTitle } from "./DealToolFrame";
import { DelayCalculator } from "./DelayCalculator";
import { money } from "./format";
import { useDeal } from "./useDeal";

type DelayTotal = { amount: number; currency: string; days: number } | null;

export function DealCosts({ dealId }: { dealId: string }) {
  const { t } = useI18n();
  const { data, error, notFound, loading, reload } = useDeal(dealId);
  const [fees, setFees] = useState<FeesData | null>(null);
  const [delay, setDelay] = useState<DelayTotal>(null);

  if (notFound) {
    return (
      <div className="page pb-12 pt-10">
        <EmptyState sticker="document" title={t("tools.dealNotFound")} action={<Button href="/deals" variant="dark">{t("tools.toDeals")}</Button>} />
      </div>
    );
  }

  return (
    <DealToolFrame dealId={dealId} detail={data} active="costs" className="pb-14">
      <ToolTitle>{t("tools.costs.title")}</ToolTitle>
      {loading ? (
        <div className="grid gap-4" role="status" aria-busy="true" aria-label={t("common.loading")}>
          <Skeleton h={132} className="rounded-card-l" />
          <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
            <Skeleton h={300} className="rounded-card-l" />
            <Skeleton h={300} className="rounded-card-l" />
          </div>
        </div>
      ) : null}
      {error && !data ? (
        <div className="notice notice-bad flex-wrap items-center justify-between" role="alert">
          <span>{error}</span>
          <Button size="s" icon="refresh" onClick={() => void reload()}>
            {t("btn.retry")}
          </Button>
        </div>
      ) : null}
      {data ? (
        <div className="grid gap-12 md:gap-14">
          <CostSummary dealId={dealId} fees={fees} delay={delay} checked={checked(data.latestRun, fees)} hasLc={!!data.lc} />
          <BankFees dealId={dealId} bankRole={data.deal.bankRole} bankName={data.deal.bankName} onData={setFees} checked={checked(data.latestRun, fees)} />
          <section id="delay" className="grid scroll-mt-[calc(var(--nav-h)+84px)] gap-4" aria-labelledby="delay-h">
            <div className="grid gap-1.5">
              <h2 id="delay-h" className="h4 text-[1.1rem] md:text-[1.2rem]">
                {t("tools.costs.delayTitle")}
              </h2>
              {/* the «Заполнить примером» button sits right below — the lead does not repeat it */}
              {data.effectiveTerms?.amount != null ? <p className="m-0 max-w-[52em] text-sm text-ink-3">{t("tools.costs.delayLead")}</p> : null}
            </div>
            <DelayCalculator initialReceipt={data.effectiveTerms?.amount ?? null} currency={data.effectiveTerms?.currency ?? null} stickyOffset={72} onTotal={setDelay} />
          </section>
        </div>
      ) : null}
    </DealToolFrame>
  );
}

/**
 * Has a check produced the discrepancy count the fee is built from? The fees come from the latest finished run; a
 * deal never checked has none, and «0 discrepancies» would then state a result that does not exist.
 */
export function checked(latestRun: DealDetail["latestRun"], fees: FeesData | null): boolean {
  return !!latestRun?.result || (fees?.discrepantDocuments ?? 0) > 0;
}

/**
 * «Сейчас по сделке»: two rows, each with its own currency — the bank's discrepancy fee and the delay cost.
 * A row is a link to its section; the one black action fixes what costs money (the open discrepancies).
 * Before any check the fee row says so (grey dot, dashed slot) and leads to «Сверка» — never a green «0».
 * 768–1023 px: the two rows share a line and the action goes under them, so a long amount keeps to its own tile.
 */
function CostSummary({ dealId, fees, delay, checked: hasRun, hasLc }: { dealId: string; fees: FeesData | null; delay: DelayTotal; checked: boolean; hasLc: boolean }) {
  const { t, lang } = useI18n();
  const base = `/deals/${encodeURIComponent(dealId)}`;
  const fee = fees ? mainFee(fees) : null;
  const n = fees?.discrepantDocuments ?? 0;
  const feeAmount = fee ? (fee.amountUzs !== null ? money(fee.amountUzs, "UZS", lang) : fee.amountUsd !== null ? money(fee.amountUsd, "USD", lang) : null) : null;
  const jump = (id: string) => (e: MouseEvent) => {
    const el = document.getElementById(id);
    if (!el) return;
    e.preventDefault();
    el.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
  };
  return (
    <section aria-labelledby="costs-sum-h" className="card grid gap-0 p-0 md:grid-cols-2 md:items-stretch lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]" style={{ padding: 0 }}>
      <h2 id="costs-sum-h" className="sr-only">
        {t("tools.costs.sumTitle")}
      </h2>
      {/* row 1 — discrepancy fee */}
      <a
        href="#fees"
        onClick={jump("fees")}
        className="group grid min-h-[96px] min-w-0 content-center gap-1.5 border-b border-line px-5 py-4 hover:bg-bg-2 md:border-b-0 md:border-r md:px-7 md:py-5"
      >
        <span className="flex items-center gap-2 text-sm font-semibold text-ink-2">
          <span className={cx("h-2.5 w-2.5 shrink-0 rounded-full", !fees || !hasRun ? "bg-ink/15" : n > 0 ? "bg-red" : "bg-mint")} aria-hidden="true" />
          {t("tools.fees.kind.discrepancy")}
        </span>
        {!fees ? (
          <Skeleton w={180} h={30} />
        ) : !hasRun ? (
          <span className="inline-flex h-[clamp(1.5rem,3vw,2rem)] w-[min(100%,200px)] rounded-[10px] border-[1.5px] border-dashed border-ink/25" aria-hidden="true" />
        ) : n > 0 && feeAmount ? (
          <span className="num min-w-0 text-[clamp(1.5rem,3vw,2rem)] text-red-ink [overflow-wrap:anywhere]">{feeAmount}</span>
        ) : (
          <span className="num min-w-0 text-[clamp(1.5rem,3vw,2rem)] [overflow-wrap:anywhere]">{money(0, "UZS", lang)}</span>
        )}
        <span className="text-sm text-ink-3">
          {!fees ? " " : !hasRun ? t("tools.costs.sumNoRun") : n > 0 ? t("tools.costs.sumDocs", { n }) : t("tools.costs.sumNoDocs")}
        </span>
      </a>
      {/* row 2 — delay */}
      <a href="#delay" onClick={jump("delay")} className="group grid min-h-[96px] min-w-0 content-center gap-1.5 border-b border-line px-5 py-4 hover:bg-bg-2 md:border-b-0 md:px-7 md:py-5">
        <span className="flex items-center gap-2 text-sm font-semibold text-ink-2">
          <span className={cx("h-2.5 w-2.5 shrink-0 rounded-full", delay ? "bg-amber" : "bg-ink/15")} aria-hidden="true" />
          {t("tools.costs.delayTitle")}
        </span>
        {delay ? (
          <span className="num min-w-0 text-[clamp(1.5rem,3vw,2rem)] [overflow-wrap:anywhere]">{money(delay.amount, delay.currency, lang)}</span>
        ) : (
          <span className="inline-flex h-[clamp(1.5rem,3vw,2rem)] w-[min(100%,200px)] items-center rounded-[10px] border-[1.5px] border-dashed border-ink/25" aria-hidden="true" />
        )}
        <span className="inline-flex items-center gap-1 text-sm text-ink-3">
          {delay ? (delay.days > 0 ? t("tools.costs.sumDelay", { n: delay.days }) : t("tools.calc.noDelay")) : t("tools.costs.sumDelayEmpty")}
          {!delay ? <Icon name="chevron-down" size={16} /> : null}
        </span>
      </a>
      <div className="flex items-center px-5 py-4 md:col-span-2 md:border-t md:border-line md:px-7 lg:col-span-1 lg:border-t-0">
        {n > 0 ? (
          <Button href={`${base}?tab=check`} variant="dark" arrow className="max-md:w-full">
            {t("tools.costs.sumFix")}
          </Button>
        ) : fees && !hasRun && hasLc ? (
          // nothing checked yet: the fee is unknown until the documents are checked
          <Button href={`${base}?tab=check`} variant="dark" arrow className="max-md:w-full">
            {t("tools.costs.sumRunCheck")}
          </Button>
        ) : (
          <span className="inline-flex items-center gap-2 text-sm font-semibold text-ink-2">
            <Icon name="info" size={18} className="text-ink-3" />
            {t("tools.costs.sumNote")}
          </span>
        )}
      </div>
    </section>
  );
}
