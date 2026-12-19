"use client";
/**
 * The deal workspace frame for the tool routes (/builder, /costs, /chat): a compact deal header and the same
 * tabs as /deals/[id] with the tool's tab active — the user never leaves the deal. The tool's own title comes
 * below as a section title, not a page-sized H1.
 */
import Link from "next/link";
import { useEffect, type ReactNode } from "react";
import { useI18n } from "@/lib/i18n";
import type { DealDetail } from "@/lib/types";
import { DealMeta } from "@/components/deal/DealHeader";
import { Icon } from "@/components/ui/Icon";
import { Skeleton } from "@/components/ui/Spinner";
import { Tabs, type TabItem } from "@/components/ui/Tabs";
import { cx } from "@/components/ui/utils";
import { shippingDocCount } from "./format";

export type ToolTab = "builder" | "costs" | "chat";

export function DealToolFrame({
  dealId,
  detail,
  active,
  className,
  compact,
  children,
}: {
  dealId: string;
  detail: DealDetail | null;
  active: ToolTab;
  className?: string;
  /** Chat: title and tabs in one row, the way back as an icon — the conversation needs the height. */
  compact?: boolean;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const base = `/deals/${encodeURIComponent(dealId)}`;
  const openCount = detail?.latestRun?.result ? detail.latestRun.result.summary.discrepancy + detail.latestRun.result.summary.needs_review : undefined;
  // shipping documents only (not the LC) — the same count as the chat chip and the /deals card
  const docKeys = detail ? shippingDocCount(detail.documents) : 0;
  const items: TabItem[] = [
    { id: "overview", label: t("deal.tab.overview"), href: base },
    { id: "documents", label: t("deal.tab.documents"), count: docKeys || undefined, href: `${base}?tab=documents` },
    // same row as /deals/[id]: «Сверка» is greyed out until there is an LC, the tools sit behind a hairline
    {
      id: "check",
      label: t("deal.tab.check"),
      count: openCount || undefined,
      href: `${base}?tab=check`,
      disabled: !!detail && !detail.lc,
      disabledHint: t("deal.roadmap.noLc"),
    },
    { id: "builder", label: t("deal.tab.builder"), href: `${base}/builder`, group: "tools" },
    { id: "costs", label: t("deal.tab.costs"), href: `${base}/costs`, group: "tools" },
    { id: "chat", label: t("deal.tab.chat"), href: `${base}/chat`, group: "tools" },
  ];
  // phones: the tabs row scrolls sideways — keep the active tab fully visible
  useEffect(() => {
    const el = document.getElementById(`deal-tab-${active}`);
    const row = el?.closest(".tabs") as HTMLElement | null;
    if (!el || !row) return;
    const r = el.getBoundingClientRect();
    const b = row.getBoundingClientRect();
    if (r.left < b.left || r.right > b.right) row.scrollLeft += r.left - b.left - Math.max(16, (b.width - r.width) / 2);
  }, [active, detail]);
  const lcNumber = detail ? (detail.deal.lcNumber ?? detail.effectiveTerms?.lcNumber ?? null) : null;

  const title = detail ? (
    <>
      <Link
        href={base}
        className={cx(
          "min-h-10 min-w-0 font-display font-extrabold text-ink hover:underline hover:decoration-2 hover:underline-offset-4",
          compact
            ? "block truncate text-[1.05rem] leading-10 tracking-[-0.03em] md:text-[1.2rem]"
            : "inline-flex items-center break-words text-[clamp(1.35rem,2.8vw,2rem)] leading-[1.08] tracking-[-0.04em]",
        )}
      >
        {detail.deal.title}
      </Link>
      {compact && lcNumber && !detail.deal.title.includes(lcNumber) ? (
        <span className="shrink-0 rounded-pill border-[1.5px] border-ink bg-lime px-2.5 py-0.5 font-display text-[0.75rem] font-bold tracking-[-0.01em] text-ink tabular-nums">
          {/^LC/i.test(lcNumber) ? lcNumber : `LC ${lcNumber}`}
        </span>
      ) : null}
    </>
  ) : (
    <Skeleton w="min(420px, 80%)" h={compact ? 28 : 36} className="my-0.5" />
  );

  // Chat: the deal title and the tabs share one row (the conversation needs the height); the way back is an icon.
  if (compact) {
    return (
      <div className={cx("page tools-root", className)}>
        <ToolsFont />
        <header className="no-print flex flex-wrap items-center gap-x-5 gap-y-1 pb-2 pt-2 md:pb-4 md:pt-4">
          <div className="flex min-w-0 flex-[1_1_18rem] items-center gap-2">
            <Link
              href="/deals"
              aria-label={t("deal.backToDeals")}
              title={t("deal.backToDeals")}
              className="-ml-2 grid h-10 w-10 shrink-0 place-items-center rounded-full text-ink-3 hover:bg-white hover:text-ink"
            >
              <Icon name="arrow-left" size={20} />
            </Link>
            {title}
          </div>
          <Tabs label={t("deal.tabs.label")} items={items} value={active} idPrefix="deal" className="min-w-0 max-w-full max-md:w-full" />
        </header>
        {children}
      </div>
    );
  }

  return (
    <div className={cx("page tools-root", className)}>
      <ToolsFont />
      <header className="grid gap-1.5 pb-2 pt-4 md:gap-2 md:pt-6">
        <Link href="/deals" className="no-print -ml-1 inline-flex min-h-10 w-fit items-center gap-1.5 rounded-full px-1 text-sm font-semibold text-ink-3 hover:text-ink">
          <Icon name="arrow-left" size={18} />
          {t("deal.backToDeals")}
        </Link>
        {detail ? (
          <div className="grid min-w-0 gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">{title}</div>
            {/* the same identity line as the deal header, so the six tabs share one header (phones: the tool comes first) */}
            <DealMeta detail={detail} className="max-sm:hidden" />
          </div>
        ) : (
          title
        )}
      </header>
      <div className="sticky-subbar no-print mb-4 md:mb-6">
        <Tabs label={t("deal.tabs.label")} items={items} value={active} idPrefix="deal" />
      </div>
      {children}
    </div>
  );
}

/**
 * Onest draws the minus sign (U+2212) as short as a hyphen, so «− 350 000 USD» reads like «- 350 000 USD».
 * Inside the tools only that one glyph comes from a system font; Unbounded figures keep their own minus.
 */
const MINUS_CSS = `@font-face{font-family:"Aniq Minus";src:local("Arial"),local("Helvetica Neue"),local("Helvetica"),local("Segoe UI"),local("Roboto");unicode-range:U+2212}
.tools-root{--font-sans:"Aniq Minus","Onest Variable","Onest",system-ui,-apple-system,"Segoe UI",sans-serif;font-family:var(--font-sans)}`;

export function ToolsFont() {
  return (
    <style href="aniq-tools-minus" precedence="default">
      {MINUS_CSS}
    </style>
  );
}

/** Section title of a tool inside the deal frame (the page H1, sized like a section). */
export function ToolTitle({ children, meta, id }: { children: ReactNode; meta?: ReactNode; id?: string }) {
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 md:mb-7">
      <h1 id={id} className="m-0 min-w-0 break-words font-display text-[clamp(1.3rem,2.4vw,1.75rem)] font-extrabold leading-[1.1] tracking-[-0.035em]">
        {children}
      </h1>
      {meta ? <div className="flex min-w-0 flex-wrap items-center gap-2">{meta}</div> : null}
    </div>
  );
}
