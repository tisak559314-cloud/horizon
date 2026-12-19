"use client";
/** /deals/[id]/builder/[draftId] — printable A4 draft (GET /api/drafts/:id). The toolbar is hidden in print. */
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api, ApiClientError } from "@/lib/api-client";
import { useI18n } from "@/lib/i18n";
import type { DraftDocument } from "@/lib/types";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon } from "@/components/ui/Icon";
import { Skeleton } from "@/components/ui/Spinner";
import { DraftPaper } from "./DraftPaper";

/** A4 sheet placeholder while the draft loads: same frame as the paper, so nothing jumps. */
function PaperSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-busy="true" aria-label={label} className="mx-auto grid w-full max-w-[860px] content-start gap-6 rounded-[6px] border border-line bg-white px-5 py-7 shadow-card sm:min-h-[1216px] sm:px-12 sm:py-12">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b-[3px] border-bg-2 pb-5">
        <div className="grid gap-2">
          <Skeleton w={200} h={18} />
          <Skeleton w={260} h={12} />
        </div>
        <div className="grid justify-items-end gap-2">
          <Skeleton w={220} h={26} />
          <Skeleton w={160} h={14} />
        </div>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} h={58} />
        ))}
      </div>
      <Skeleton h={96} />
      <div className="ml-auto grid w-full max-w-[400px] gap-2">
        <Skeleton h={30} />
        <Skeleton h={30} />
      </div>
    </div>
  );
}

export function DraftPrint({ dealId, draftId }: { dealId: string; draftId: string }) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<DraftDocument | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const builderHref = `/deals/${encodeURIComponent(dealId)}/builder`;

  const load = useCallback(
    () =>
      api<{ draft: DraftDocument }>(`/api/drafts/${encodeURIComponent(draftId)}`).then(
        (r) => {
          // a draft of another deal under this deal's address is «not found» (as on the kit page)
          if (r.draft.dealId !== dealId) {
            setNotFound(true);
            return;
          }
          setDraft(r.draft);
          setError(null);
        },
        (e: unknown) => {
          if (e instanceof ApiClientError && e.status === 404) setNotFound(true);
          else setError(e instanceof Error ? e.message : t("common.error"));
        },
      ),
    [draftId, dealId, t],
  );

  useEffect(() => {
    void load();
  }, [load]);

  if (notFound) {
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

  const title = draft ? [t(`tools.b.type.${draft.docType}`), draft.number].filter(Boolean).join(" ") : null;

  return (
    <div className="page pb-12 print:pb-0">
      <style>{"@media print { @page { size: A4; margin: 14mm 14mm 16mm; } html, body { background: #fff !important; } }"}</style>
      <div className="no-print mx-auto grid max-w-[860px] gap-3 pt-5 pb-4 md:pt-8">
        <Link href={builderHref} className="-ml-1 inline-flex min-h-10 w-fit items-center gap-1.5 rounded-full px-1 text-sm font-semibold text-ink-3 hover:text-ink">
          <Icon name="arrow-left" size={18} />
          {t("tools.print.back")}
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {title && draft ? (
              <h1 className="h3 m-0 min-w-0 break-words">
                {t(`tools.b.type.${draft.docType}`)}
                {draft.number ? (
                  <>
                    {" "}
                    <span className="whitespace-nowrap">{draft.number}</span>
                  </>
                ) : null}
              </h1>
            ) : error ? <h1 className="h3 m-0">{t("tools.print.title")}</h1> : <Skeleton w={240} h={28} />}
            {draft?.attachedDocumentVersionId ? <Badge tone="ok">{t("tools.b.inDeal")}</Badge> : draft ? <Badge>{t("tools.b.draft")}</Badge> : null}
          </div>
          {draft ? (
            <Button variant="dark" icon="print" onClick={() => window.print()}>
              {t("tools.print.print")}
            </Button>
          ) : null}
        </div>
        {draft ? <p className="m-0 text-sm text-ink-3">{t("tools.print.hint")}</p> : null}
      </div>
      {error ? (
        <div className="notice notice-bad no-print mx-auto max-w-[860px] flex-wrap items-center justify-between" role="alert">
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
      {!draft && !error ? <PaperSkeleton label={t("common.loading")} /> : null}
      {draft ? <DraftPaper draft={draft} className="sm:min-h-[1216px] print:min-h-0" /> : null}
    </div>
  );
}
