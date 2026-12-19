"use client";
/**
 * /deals/[id]/costs — «Расходы по сделке» inside the deal frame: a two-row summary (what the open discrepancies cost
 * at the bank, what the payment delay costs), then bank fees (GET /api/deals/:id/fees) and the delay calculator
 * prefilled with the LC amount only. Amounts in different currencies are never added together.
 */
import { useState, type MouseEvent } from "react";
import { useI18n } from "@/lib/i18n";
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
          <CostSummary dealId={dealId} fees={fees} delay={delay} />
          <BankFees dealId={dealId} bankRole={data.deal.bankRole} bankName={data.deal.bankName} onData={setFees} />
          <section id="delay" className="grid scroll-mt-[calc(var(--nav-h)+84px)] gap-4" aria-labelledby="delay-h">
            <div className="grid gap-1.5">
              <h2 id="delay-h" className="h4 text-[1.1rem] md:text-[1.2rem]">
                {t("tools.costs.delayTitle")}
              </h2>
              <p className="m-0 max-w-[52em] text-sm text-ink-3">
                {data.effectiveTerms?.amount != null ? t("tools.costs.delayLead") : t("tools.costs.delayLeadNoLc")}
              </p>
            </div>
            <DelayCalculator initialReceipt={data.effectiveTerms?.amount ?? null} currency={data.effectiveTerms?.currency ?? null} stickyOffset={72} onTotal={setDelay} />
          </section>
        </div>
      ) : null}
    </DealToolFrame>
  );
}

/**
 * «Сейчас по сделке»: two rows, each with its own currency — the bank's discrepancy fee and the delay cost.
 * A row is a link to its section; the one black action fixes what costs money (the open discrepancies).
 */
function CostSummary({ dealId, fees, delay }: { dealId: string; fees: FeesData | null; delay: DelayTotal }) {
  const { t, lang } = useI18n();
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
    <section aria-labelledby="costs-sum-h" className="card grid gap-0 p-0 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] md:items-stretch" style={{ padding: 0 }}>
      <h2 id="costs-sum-h" className="sr-only">
        {t("tools.costs.sumTitle")}
      </h2>
      {/* row 1 — discrepancy fee */}
      <a href="#fees" onClick={jump("fees")} className="group grid min-h-[96px] content-center gap-1.5 border-b border-line px-5 py-4 hover:bg-bg-2 md:border-b-0 md:border-r md:px-7 md:py-5">
        <span className="flex items-center gap-2 text-sm font-semibold text-ink-2">
          <span className={cx("h-2.5 w-2.5 shrink-0 rounded-full", !fees ? "bg-ink/15" : n > 0 ? "bg-red" : "bg-mint")} aria-hidden="true" />
          {t("tools.fees.kind.discrepancy")}
        </span>
        {!fees ? (
          <Skeleton w={180} h={30} />
        ) : n > 0 && feeAmount ? (
          <span className="num text-[clamp(1.5rem,3vw,2rem)] text-red-ink">{feeAmount}</span>
        ) : (
          <span className="num text-[clamp(1.5rem,3vw,2rem)]">{money(0, "UZS", lang)}</span>
        )}
        <span className="text-sm text-ink-3">{!fees ? " " : n > 0 ? t("tools.costs.sumDocs", { n }) : t("tools.costs.sumNoDocs")}</span>
      </a>
      {/* row 2 — delay */}
      <a href="#delay" onClick={jump("delay")} className="group grid min-h-[96px] content-center gap-1.5 border-b border-line px-5 py-4 hover:bg-bg-2 md:border-b-0 md:px-7 md:py-5">
        <span className="flex items-center gap-2 text-sm font-semibold text-ink-2">
          <span className={cx("h-2.5 w-2.5 shrink-0 rounded-full", delay ? "bg-amber" : "bg-ink/15")} aria-hidden="true" />
          {t("tools.costs.delayTitle")}
        </span>
        {delay ? (
          <span className="num text-[clamp(1.5rem,3vw,2rem)]">{money(delay.amount, delay.currency, lang)}</span>
        ) : (
          <span className="inline-flex h-[clamp(1.5rem,3vw,2rem)] w-[min(100%,200px)] items-center rounded-[10px] border-[1.5px] border-dashed border-ink/25" aria-hidden="true" />
        )}
        <span className="inline-flex items-center gap-1 text-sm text-ink-3">
          {delay ? t("tools.costs.sumDelay", { n: delay.days }) : t("tools.costs.sumDelayEmpty")}
          {!delay ? <Icon name="chevron-down" size={16} /> : null}
        </span>
      </a>
      <div className="flex items-center px-5 py-4 md:px-7">
        {n > 0 ? (
          <Button href={`/deals/${encodeURIComponent(dealId)}?tab=check`} variant="dark" arrow className="max-md:w-full">
            {t("tools.costs.sumFix")}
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
