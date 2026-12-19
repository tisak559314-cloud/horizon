"use client";
import { fmtDate, useT } from "@/lib/i18n";
import type { DealDetail, DocType, RoadmapTask } from "@/lib/types";
import { Card } from "@/components/ui/Card";
import { cx } from "@/components/ui/utils";
import { tashkentParts } from "@/components/shell/format";
import { Icon } from "@/components/ui/Icon";
import { Spinner } from "@/components/ui/Spinner";
import { Sticker } from "@/components/ui/Sticker";
import { Amendments } from "./Amendments";
import { DeadlinesPanel } from "./DeadlinesPanel";
import { actualShipmentDate, extractionWarning, requiredCoverage } from "./helpers";
import { LcTermsCard } from "./LcTermsCard";
import { RequiredDocs } from "./RequiredDocs";
import { Roadmap } from "./Roadmap";
import { UploadPanel } from "./UploadPanel";

export function OverviewTab({
  detail,
  today,
  onChanged,
  onUpload,
  onTaskUpdated,
  onOpenCheck,
}: {
  detail: DealDetail;
  today: string;
  onChanged: () => void;
  onUpload: (docType: DocType) => void;
  onTaskUpdated: (task: RoadmapTask) => void;
  /** «Открыть сверку» on the last-check card. */
  onOpenCheck?: () => void;
}) {
  const { deal, lc, effectiveTerms, deadlines, amendments, tasks, documents } =
    detail;
  const t = useT();
  const coverage = requiredCoverage(effectiveTerms, documents);
  const roadmapFirst = deal.mode === "roadmap";

  if (!lc || !effectiveTerms) {
    return (
      <div className="grid gap-5">
        <LcUploadCard dealId={deal.id} detail={detail} onUploaded={onChanged} />
        {tasks.length > 0 && (
          <Roadmap
            dealId={deal.id}
            tasks={tasks}
            today={today}
            hasLc={false}
            dealLang={deal.reportLanguage}
            onChanged={onChanged}
            onTaskUpdated={onTaskUpdated}
          />
        )}
      </div>
    );
  }

  // the LC was read, but not as it should have been (e.g. the AI failed and the text layer was used)
  const lcDoc = lc.documentVersionId ? documents.find((d) => d.id === lc.documentVersionId) : undefined;
  const lcWarning = lcDoc ? extractionWarning(lcDoc, detail.ai.enabled, t) : null;
  const termsCard = (
    <LcTermsCard
      dealId={deal.id}
      lc={lc}
      terms={effectiveTerms}
      amendments={amendments}
      warning={lcWarning}
      onChanged={onChanged}
    />
  );
  const required = (
    <RequiredDocs dealId={deal.id} items={coverage} onUpload={onUpload} quiet />
  );
  const amend = <Amendments amendments={amendments} onChanged={onChanged} />;
  const roadmap = (
    <Roadmap
      dealId={deal.id}
      tasks={tasks}
      today={today}
      hasLc
      dealLang={deal.reportLanguage}
      onChanged={onChanged}
      onTaskUpdated={onTaskUpdated}
    />
  );

  return (
    <div className="grid gap-5">
      {!roadmapFirst && detail.latestRun?.result ? (
        <LastCheck detail={detail} onOpen={onOpenCheck} />
      ) : null}
      {deadlines ? (
        // «Начать» on phones: the plan first — its first task is the nearest deadline; the dates right after it,
        // before the static LC fields (order classes below; desktop keeps the dates on top)
        <div className={cx(roadmapFirst && "max-md:order-2")}>
          <DeadlinesPanel
            deadlines={deadlines}
            today={today}
            tasks={tasks}
            issueDate={effectiveTerms.issueDate}
            actualShipment={actualShipmentDate(detail)}
          />
        </div>
      ) : null}
      {roadmapFirst ? (
        // «Начать»: the plan is the main thing — wide column; what to prepare and the LC terms beside it.
        // Phones: the two columns dissolve into the page grid → roadmap · dates · documents · LC terms.
        <div className="grid items-start gap-5 max-md:contents lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          <div className="grid gap-5 max-md:order-1">{roadmap}</div>
          <div className="grid gap-5 max-md:contents">
            <div className="max-md:order-3">{required}</div>
            <div className="grid gap-5 max-md:order-4">
              {termsCard}
              {amend}
            </div>
          </div>
        </div>
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="grid gap-5">
            {termsCard}
            {amend}
          </div>
          <div className="grid gap-5">
            {required}
            {roadmap}
          </div>
        </div>
      )}
    </div>
  );
}

/** Check mode: what the last check said — one quiet row; the whole row opens «Сверка». */
function LastCheck({ detail, onOpen }: { detail: DealDetail; onOpen?: () => void }) {
  const t = useT();
  const run = detail.latestRun!;
  const s = run.result!.summary;
  const open = s.discrepancy + s.needs_review;
  const when = tashkentParts(run.createdAt);
  const body = (
    <>
      <span
        className={cx(
          "grid h-10 w-10 flex-none place-items-center rounded-full border-[1.5px] border-ink",
          open ? "bg-paper text-red-ink" : "bg-lime text-ink",
        )}
        aria-hidden="true"
      >
        <Icon name={open ? "alert" : "check"} size={18} />
      </span>
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span id="last-check-h" className="font-display text-[1rem] leading-tight font-bold tracking-[-0.02em]">
          {s.discrepancy > 0
            ? t("deal.lastCheck.discrepancies", { n: s.discrepancy })
            : s.needs_review > 0
              ? t("deal.lastCheck.review", { n: s.needs_review })
              : t("deal.lastCheck.clear")}
          {/* the dot travels with its text: a wrap never leaves a lone «·» at the end of the line */}{" "}
          <span className="font-sans text-[0.9rem] font-semibold whitespace-nowrap text-ink-3">· {t("deal.lastCheck.ok", { n: s.ok })}</span>
        </span>
        <span className="text-[0.8rem] font-semibold text-ink-3 tabular-nums">
          {/* date and time never part: a no-break space between them */}
          {t("deal.lastCheck.label", { date: `${fmtDate(when.day)}\u00a0${when.time}` })}
          {run.stale ? <span className="text-amber-ink"> · {t("deal.check.staleShort")}</span> : null}
        </span>
      </span>
      {/* a status row, not a second named action: the header's black button is the one «К расхождению» —
          the whole row still opens «Сверка», marked by the arrow alone */}
      {onOpen ? (
        <>
          <Icon name="arrow-right" size={18} className="flex-none text-ink-2" />
          <span className="sr-only">{t("deal.lastCheck.open")}</span>
        </>
      ) : null}
    </>
  );
  const cls = "flex w-full items-center gap-3.5 rounded-card-l border border-line bg-paper px-4 py-3 text-left md:px-5";
  return onOpen ? (
    <section aria-labelledby="last-check-h">
      <button type="button" onClick={onOpen} className={cx(cls, "transition-colors hover:border-ink")}>
        {body}
      </button>
    </section>
  ) : (
    <section aria-labelledby="last-check-h" className={cls}>
      {body}
    </section>
  );
}

/** Big «Загрузите аккредитив» card shown while the deal has no LC terms yet. */
function LcUploadCard({
  dealId,
  detail,
  onUploaded,
}: {
  dealId: string;
  detail: DealDetail;
  onUploaded: () => void;
}) {
  const t = useT();
  const lcDocs = detail.documents.filter(
    (d) => d.docType === "LC" && !d.superseded,
  );
  const reading = lcDocs.find(
    (d) => d.status === "processing" || d.status === "uploaded",
  );
  const failed = lcDocs.find((d) => d.status === "error");

  return (
    <Card
      as="section"
      className="overflow-hidden"
      aria-labelledby="lc-upload-h"
    >
      <div className="grid gap-6 md:grid-cols-[1fr_auto] md:items-start">
        <div className="grid gap-3">
          <h2 id="lc-upload-h" className="h2">
            {t("deal.lcUpload.title")}
          </h2>
          <p className="m-0 max-w-[38em] text-ink-2">
            {t("deal.lcUpload.text")}
          </p>
        </div>
        <Sticker
          name="document"
          size={96}
          rotate={8}
          className="hidden md:block"
        />
      </div>
      {reading ? (
        <div className="notice mt-6 items-center" role="status">
          <Spinner size={18} />
          <span>{t("deal.lcUpload.reading", { name: reading.filename })}</span>
        </div>
      ) : (
        <>
          {failed ? (
            <div className="notice notice-bad mt-6" role="alert">
              <Icon name="alert" size={18} className="mt-0.5 flex-none" />
              <span>
                <strong>{t("deal.lcUpload.failed")}</strong>{" "}
                {failed.statusMessage ?? ""}
              </span>
            </div>
          ) : lcDocs.some((d) => d.status === "ready") ? (
            <div className="notice notice-warn mt-6" role="status">
              <Icon name="alert" size={18} className="mt-0.5 flex-none" />
              <span>{t("deal.lcUpload.noTerms")}</span>
            </div>
          ) : null}
          <UploadPanel
            className="mt-6"
            dealId={dealId}
            docType="LC"
            fixedType
            multiple={false}
            label={t("deal.lcUpload.drop")}
            title={
              // nothing to drag on a phone: touch screens read «Выберите файл аккредитива»
              <>
                <span className="dz-mouse">{t("deal.lcUpload.drop")}</span>
                <span className="dz-touch">{t("deal.lcUpload.pick")}</span>
              </>
            }
            submitLabel={t("deal.lcUpload.submit")}
            onUploaded={onUploaded}
          />
          {/* what the LC turns into — dashed «slots» for the numbers that will appear */}
          <div className="mt-5 flex flex-wrap items-center gap-2">
            <span className="mr-1 text-[0.85rem] font-semibold text-ink-3">
              {t("deal.lcUpload.youGet")}
            </span>
            {(["deadlines", "docs", "plan"] as const).map((k) => (
              <span
                key={k}
                className="inline-flex min-h-9 items-center gap-2 rounded-pill border-[1.5px] border-dashed border-ink/35 px-3.5 text-[0.85rem] font-semibold text-ink-2"
              >
                <Icon
                  name={
                    k === "deadlines"
                      ? "clock"
                      : k === "docs"
                        ? "files"
                        : "list"
                  }
                  size={15}
                  className="flex-none"
                />
                {t(`deal.lcUpload.get.${k}`)}
              </span>
            ))}
          </div>
        </>
      )}
    </Card>
  );
}
