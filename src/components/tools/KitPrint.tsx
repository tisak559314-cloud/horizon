"use client";
/**
 * /deals/[id]/builder/kit?ids=a,b,c — the whole set on A4 sheets, one document per page (GET /api/drafts/:id each).
 * The toolbar and the contents strip are hidden in print; every paper starts on a new page.
 */
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api-client";
import { useI18n } from "@/lib/i18n";
import type { DraftDocument } from "@/lib/types";
import { Button } from "@/components/ui/Button";
import { DocTypeIcon } from "@/components/ui/DocTypeIcon";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon } from "@/components/ui/Icon";
import { Skeleton } from "@/components/ui/Spinner";
import { DRAFT_ICON, DRAFT_TYPES } from "./builder";
import { DraftPaper } from "./DraftPaper";

export function KitPrint({ dealId, ids }: { dealId: string; ids: string[] }) {
  const { t } = useI18n();
  const [drafts, setDrafts] = useState<DraftDocument[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const builderHref = `/deals/${encodeURIComponent(dealId)}/builder`;
  const key = ids.join(",");

  const load = useCallback(() => {
    const list = key ? key.split(",") : [];
    return Promise.allSettled(list.map((id) => api<{ draft: DraftDocument }>(`/api/drafts/${encodeURIComponent(id)}`))).then((rs) => {
      const ok = rs.flatMap((r) => (r.status === "fulfilled" && r.value.draft.dealId === dealId ? [r.value.draft] : []));
      ok.sort((a, b) => DRAFT_TYPES.indexOf(a.docType) - DRAFT_TYPES.indexOf(b.docType));
      setDrafts(ok);
      setError(ok.length < list.length && ok.length ? t("tools.kitPrint.partial", { n: list.length - ok.length }) : null);
    });
  }, [key, dealId, t]);

  useEffect(() => {
    void load();
  }, [load]);

  if (drafts && !drafts.length) {
    return (
      <div className="page pb-12 pt-10">
        <EmptyState
          sticker="document"
          title={t("tools.print.notFound")}
          text={t("tools.print.notFoundText")}
          action={
            <Button href={builderHref} variant="dark" icon="arrow-left">
              {t("tools.print.back")}
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <div className="page pb-12 print:pb-0">
      <style>{"@media print { @page { size: A4; margin: 14mm 14mm 16mm; } html, body { background: #fff !important; } .kit-sheet + .kit-sheet { break-before: page; } }"}</style>
      <div className="no-print mx-auto grid max-w-[860px] gap-3 pb-5 pt-5 md:pt-8">
        <Link href={builderHref} className="-ml-1 inline-flex min-h-10 w-fit items-center gap-1.5 rounded-full px-1 text-sm font-semibold text-ink-3 hover:text-ink">
          <Icon name="arrow-left" size={18} />
          {t("tools.print.back")}
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="h3 m-0">{t("tools.kitPrint.title")}</h1>
          {drafts ? (
            <Button variant="dark" icon="print" onClick={() => window.print()}>
              {t("tools.kitPrint.print", { n: drafts.length })}
            </Button>
          ) : (
            <Skeleton w={200} h={48} />
          )}
        </div>
        {drafts ? (
          <ol className="no-scrollbar m-0 flex list-none gap-2 overflow-x-auto p-0" aria-label={t("tools.kitPrint.contents")}>
            {drafts.map((d, i) => (
              <li key={d.id} className="shrink-0">
                <a href={`#sheet-${d.id}`} className="inline-flex min-h-10 items-center gap-2 rounded-pill bg-white py-1 pl-1.5 pr-3.5 text-sm font-semibold ring-1 ring-line hover:ring-ink">
                  <span className="grid h-7 w-7 place-items-center rounded-full bg-bg-2 tabular-nums">{i + 1}</span>
                  <DocTypeIcon docType={DRAFT_ICON[d.docType]} size={16} />
                  {t(`tools.b.short.${d.docType}`)}
                </a>
              </li>
            ))}
          </ol>
        ) : null}
        {drafts ? <p className="m-0 text-sm text-ink-3">{t("tools.kitPrint.hint")}</p> : null}
        {error ? (
          <p className="notice notice-warn m-0" role="status">
            <Icon name="alert" size={18} />
            <span>{error}</span>
          </p>
        ) : null}
      </div>
      {drafts ? (
        <div className="grid gap-8 print:block">
          {drafts.map((d) => (
            <section key={d.id} id={`sheet-${d.id}`} className="kit-sheet scroll-mt-24" aria-label={t(`tools.b.type.${d.docType}`)}>
              <DraftPaper draft={d} className="sm:min-h-[1216px] print:min-h-0" />
            </section>
          ))}
        </div>
      ) : (
        <div role="status" aria-busy="true" aria-label={t("common.loading")} className="mx-auto grid w-full max-w-[860px] gap-4 rounded-[6px] border border-line bg-white px-5 py-7 shadow-card sm:min-h-[1216px] sm:px-12 sm:py-12">
          <Skeleton w={260} h={26} />
          <Skeleton h={58} />
          <Skeleton h={96} />
          <Skeleton h={96} />
        </div>
      )}
    </div>
  );
}
