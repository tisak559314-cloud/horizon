"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/api-client";
import { fmtDate, useT } from "@/lib/i18n";
import type {
  AiSummary,
  CheckRun,
  Coverage,
  DealDetail,
  Finding,
  FindingStatus,
  RunDiff,
} from "@/lib/types";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { DocTypeIcon } from "@/components/ui/DocTypeIcon";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon } from "@/components/ui/Icon";
import { Skeleton } from "@/components/ui/Spinner";
import { cx } from "@/components/ui/utils";
import { tashkentParts } from "@/components/shell/format";
import { FindingCard, FindingRow } from "./FindingCard";
import {
  isOpen,
  keepNumbers,
  lcDocumentId,
  prettyModel,
  primaryAction,
  repeats,
  readManualChecks,
  runCounters,
  sortFindings,
  writeManualChecks,
  byDocOrder,
} from "./helpers";
import { errText } from "./useDeal";

const STATUSES: FindingStatus[] = [
  "discrepancy",
  "needs_review",
  "ok",
  "not_applicable",
];
const TILE: Record<FindingStatus, string> = {
  ok: "bg-mint-soft text-mint-ink",
  discrepancy: "bg-red-soft text-red-ink",
  needs_review: "bg-amber-soft text-amber-ink",
  not_applicable: "bg-[#eceef4] text-ink-3",
};

export function CheckTab({
  detail,
  checking,
  onCheck,
  onUploadDocs,
}: {
  detail: DealDetail;
  checking: boolean;
  onCheck: () => void;
  /** No shipping documents yet: the way forward is the upload zone on «Документы». */
  onUploadDocs?: () => void;
}) {
  const t = useT();
  const dealId = detail.deal.id;
  const latestId = detail.latestRun?.id ?? null;
  const [selectedId, setSelectedId] = useState<string | null>(latestId);
  const [view, setView] = useState<{
    run: CheckRun;
    diff: RunDiff | null;
    previousRunId: string | null;
  } | null>(null);
  const [runs, setRuns] = useState<CheckRun[] | null>(null);
  const [error, setError] = useState<{ id: string; message: string } | null>(
    null,
  );
  const [nonce, setNonce] = useState(0);

  // a new run (or a re-check) becomes the selected one
  const [prevLatest, setPrevLatest] = useState(latestId);
  if (prevLatest !== latestId) {
    setPrevLatest(latestId);
    setSelectedId(latestId);
  }

  const staleFlag = detail.latestRun?.stale;
  useEffect(() => {
    let alive = true;
    api<{ runs: CheckRun[] }>(
      `/api/deals/${encodeURIComponent(dealId)}/runs`,
    ).then(
      (r) => alive && setRuns(r.runs),
      () => alive && setRuns([]),
    );
    return () => {
      alive = false;
    };
  }, [dealId, latestId, staleFlag]);

  useEffect(() => {
    if (!selectedId) return;
    let alive = true;
    api<{ run: CheckRun; diff: RunDiff | null; previousRunId: string | null }>(
      `/api/runs/${encodeURIComponent(selectedId)}`,
    ).then(
      (r) => {
        if (!alive) return;
        setView(r);
        setError(null);
      },
      (e) =>
        alive &&
        setError({ id: selectedId, message: errText(e, t("common.error")) }),
    );
    return () => {
      alive = false;
    };
    // the stale flag of the latest run flips when documents change → refresh the view
  }, [selectedId, staleFlag, nonce, t]);

  if (!latestId) {
    // not run yet — a neutral picture (the green shield means «passed» elsewhere) and the step that comes first
    const noDocs = primaryAction(detail) === "uploadDocs";
    return (
      <Card>
        <EmptyState
          sticker="document"
          title={t("deal.check.emptyTitle")}
          text={
            !detail.lc
              ? t("deal.check.emptyNoLc")
              : noDocs
                ? t("deal.check.emptyNoDocs")
                : t("deal.check.emptyText")
          }
          action={
            !detail.lc ? (
              <Button
                variant="dark"
                icon="upload"
                href={`/deals/${encodeURIComponent(dealId)}`}
              >
                {t("deal.lcUpload.title")}
              </Button>
            ) : noDocs ? (
              onUploadDocs ? (
                <Button icon="upload" onClick={onUploadDocs}>
                  {t("deal.primary.uploadDocs")}
                </Button>
              ) : null
            ) : (
              <Button icon="shield" loading={checking} onClick={onCheck}>
                {t("deal.action.check")}
              </Button>
            )
          }
        />
      </Card>
    );
  }

  if (error && error.id === selectedId)
    return (
      <div className="notice notice-bad items-center" role="alert">
        <span className="flex-1">{error.message}</span>
        <Button size="s" icon="refresh" onClick={() => setNonce((n) => n + 1)}>
          {t("btn.retry")}
        </Button>
      </div>
    );
  if (!view || view.run.id !== selectedId)
    return <CheckSkeleton label={t("common.loading")} />;

  const run = view.run;
  const isLatest = run.id === latestId;

  return (
    <div className="grid gap-5">
      {!isLatest && (
        // the text keeps a real width: on a phone the button drops to its own line instead of squeezing the words
        <div className="notice flex-wrap items-center" role="status">
          <Icon name="info" size={18} className="flex-none" />
          <span className="min-w-0 flex-1 basis-[13rem]">
            {t("deal.check.viewingOld", { date: runDateTime(run.createdAt) })}
          </span>
          <Button size="s" onClick={() => setSelectedId(latestId)}>
            {t("deal.check.toLatest")}
          </Button>
        </div>
      )}
      {run.stale && isLatest && (
        <div
          className="notice notice-warn flex-wrap items-center"
          role="status"
        >
          <Icon name="alert" size={20} className="flex-none" />
          <span className="min-w-0 flex-1 basis-[13rem] font-semibold">
            {t("deal.check.stale")}
          </span>
          <Button size="s" icon="refresh" loading={checking} onClick={onCheck}>
            {t("deal.check.again")}
          </Button>
        </div>
      )}
      {run.status === "error" && (
        <div className="notice notice-bad" role="alert">
          <Icon name="alert" size={18} className="mt-0.5 flex-none" />
          <span>{run.error ?? t("common.error")}</span>
        </div>
      )}
      {run.result ? (
        <RunView
          run={run}
          diff={view.diff}
          detail={detail}
          checking={checking}
          onCheck={onCheck}
        />
      ) : null}
      <RunHistory runs={runs} selectedId={run.id} onSelect={setSelectedId} />
    </div>
  );
}

export function runDateTime(iso: string): string {
  const p = tashkentParts(iso);
  return `${fmtDate(p.day)} ${p.time}`;
}

export function RunView({
  run,
  diff,
  detail,
}: {
  run: CheckRun;
  diff: RunDiff | null;
  detail: DealDetail;
  checking: boolean;
  onCheck: () => void;
}) {
  const t = useT();
  const result = run.result!;
  const sorted = sortFindings(result.findings);
  const open = sorted.filter(isOpen);
  const closedish = sorted.filter((f) => !isOpen(f));
  const lcDocId = lcDocumentId(detail);
  const dealId = detail.deal.id;
  const runDate = fmtDate(tashkentParts(run.createdAt).day);

  return (
    <>
      {diff && diff.closed.length > 0 && <FixedCallout closed={diff.closed} />}

      <Card as="section" aria-labelledby="sum-h" className="grid gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="sum-h" className="h3">
            {t("deal.check.summary")}
          </h2>
          <span className="text-[0.85rem] text-ink-3 tabular-nums">
            {t("deal.check.runMeta", {
              date: runDateTime(run.createdAt),
              rules: run.rulesVersion,
              n: run.inputVersionIds.length,
            })}
          </span>
        </div>
        {/* four tiles (two on phones): the number on top, the status under it — numbers on one line */}
        <dl className="m-0 grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-2.5">
          {STATUSES.map((s) => (
            <div
              key={s}
              className={cx(
                "flex min-w-0 flex-col-reverse justify-end gap-1 rounded-card px-3.5 py-2.5 sm:px-4 sm:py-3",
                result.summary[s] === 0 ? TILE.not_applicable : TILE[s],
              )}
            >
              <dt className="flex min-w-0 items-start gap-1.5 text-[0.8rem] leading-tight font-bold sm:text-[0.82rem]">
                <span
                  className="mt-[0.3em] h-2 w-2 flex-none rounded-full bg-current"
                  aria-hidden="true"
                />
                <span className="min-w-0 break-words">{t(`status.${s}`)}</span>
              </dt>
              <dd className="num m-0 text-[1.6rem] leading-none sm:text-[2rem]">{result.summary[s]}</dd>
            </div>
          ))}
        </dl>
        {/* the conclusion — the fixed final line of the report, word for word, as one quiet line */}
        <FinalLine text={result.finalLine} clear={open.length === 0} />
        {/* what to do and what is fine — the AI / rules verdict, without repeating the verdict itself */}
        {run.aiSummary ? (
          <AiPoints
            summary={run.aiSummary}
            shown={[
              ...open.flatMap((f) => [f.title, f.message, f.action ?? ""]),
              ...result.coverage.manualChecks,
              result.finalLine,
            ]}
          />
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button
            size="s"
            icon="print"
            href={`/deals/${encodeURIComponent(dealId)}/report/${encodeURIComponent(run.id)}`}
          >
            {t("deal.check.print")}
          </Button>
          <Button size="s" icon="calculator" href={`/deals/${encodeURIComponent(dealId)}/costs`}>
            {t("deal.check.cost")}
          </Button>
        </div>
      </Card>

      {diff && diff.opened.length > 0 && <NewSince opened={diff.opened} />}

      <section aria-labelledby="open-h" className="mt-2 grid gap-4">
        <h2 id="open-h" className="h3 flex flex-wrap items-center gap-3">
          {open.length
            ? t("deal.check.openTitle", { n: open.length })
            : t("deal.check.noOpen")}
        </h2>
        {open.map((f, i) => (
          <FindingCard
            key={f.id}
            finding={f}
            index={i}
            runDate={runDate}
            dealId={dealId}
            lcDocId={lcDocId}
          />
        ))}
      </section>

      {closedish.length > 0 && (
        <Card
          as="section"
          pad="s"
          aria-label={t("deal.check.passedTitle", { n: closedish.length })}
        >
          <details className="group">
            <summary className="-m-1 flex min-h-10 cursor-pointer list-none items-center gap-2.5 rounded-field p-1 font-display text-[0.95rem] font-bold [&::-webkit-details-marker]:hidden">
              <span
                className="grid h-7 w-7 flex-none place-items-center rounded-full bg-mint-soft text-mint-ink"
                aria-hidden="true"
              >
                <Icon name="check" size={14} />
              </span>
              <span className="min-w-0 flex-1">
                {t("deal.check.passedTitle", { n: closedish.length })}
              </span>
              <Icon
                name="chevron-down"
                size={18}
                className="flex-none transition-transform group-open:rotate-180"
              />
            </summary>
            <ul className="mt-2 mb-0 p-0" style={{ listStyle: "none" }}>
              {closedish.map((f) => (
                <FindingRow key={f.id} finding={f} />
              ))}
            </ul>
          </details>
        </Card>
      )}

      <CoverageBlock key={run.id} coverage={result.coverage} runId={run.id} />
    </>
  );
}

/** The fixed final line of the report, word for word: one quiet line with a status dot — no box, no display font. */
function FinalLine({ text, clear }: { text: string; clear: boolean }) {
  return (
    <p className="m-0 flex items-start gap-2.5 text-[0.94rem] leading-snug font-semibold text-ink">
      <span
        className={cx(
          "mt-[0.2em] grid h-5 w-5 flex-none place-items-center rounded-full",
          clear ? "border-[1.5px] border-ink bg-lime text-ink" : "bg-amber text-ink",
        )}
        aria-hidden="true"
      >
        <Icon name={clear ? "check" : "alert"} size={12} />
      </span>
      <span className="min-w-0">{text}</span>
    </p>
  );
}

function CheckSkeleton({ label }: { label: string }) {
  return (
    <div
      className="grid gap-5"
      role="status"
      aria-label={label}
      aria-busy="true"
    >
      <div className="card grid gap-4">
        <Skeleton w="35%" h={26} />
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} h={84} className="rounded-[1.25rem]" />
          ))}
        </div>
      </div>
      <Skeleton h={260} className="rounded-[1.75rem]" />
      <Skeleton h={320} className="rounded-[1.75rem]" />
    </div>
  );
}

/**
 * The model's (or the rules') points inside the summary card: only what the finding cards, the manual checklist
 * and the final line do not already say; «что в порядке» folded. The verdict itself is the final line above.
 */
function AiPoints({ summary, shown = [] }: { summary: AiSummary; shown?: string[] }) {
  const t = useT();
  const cons = summary.cons.filter((c) => !repeats(c, shown));
  const recs = summary.recommendations.filter((r) => !repeats(r, [...shown, ...summary.cons], 0.55));
  const by = summary.generatedBy === "ai" ? t("deal.check.byAi", { model: prettyModel(summary.model) }) : t("deal.check.byRules");
  if (cons.length === 0 && recs.length === 0 && summary.pros.length === 0) return null;
  return (
    <div className="grid gap-3 border-t border-line pt-4">
      {cons.length > 0 || recs.length > 0 ? (
        <div className={cx("grid gap-4", cons.length > 0 && recs.length > 0 && "md:grid-cols-2")}>
          {cons.length > 0 ? <VerdictList title={t("deal.check.cons")} items={cons} mark="−" className="text-red-ink" /> : null}
          {recs.length > 0 ? <VerdictList title={t("deal.check.todo")} items={recs} mark="→" className="text-ink" /> : null}
        </div>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        {summary.pros.length > 0 ? (
          <details className="group min-w-0">
            <summary className="-ml-1 inline-flex min-h-10 cursor-pointer list-none items-center gap-1.5 rounded-pill px-1 text-[0.88rem] font-semibold text-ink-2 hover:text-ink [&::-webkit-details-marker]:hidden">
              <Icon name="chevron-down" size={16} className="transition-transform group-open:rotate-180" />
              {t("deal.check.prosN", { n: summary.pros.length })}
            </summary>
            <div className="mt-1 mb-2">
              <VerdictList title="" items={summary.pros} mark="+" className="text-mint-ink" />
            </div>
          </details>
        ) : (
          <span />
        )}
        <span className="inline-flex items-center gap-1.5 text-[0.8rem] text-ink-3">
          <Icon name="sparkle" size={13} className="flex-none" />
          {by}
        </span>
      </div>
    </div>
  );
}

function VerdictList({
  title,
  items,
  mark,
  className,
  ordered,
  limit,
}: {
  title: string;
  items: string[];
  mark: string;
  className?: string;
  ordered?: boolean;
  limit?: number;
}) {
  const t = useT();
  const [all, setAll] = useState(false);
  const Tag = ordered ? "ol" : "ul";
  const hidden = limit && !all ? Math.max(0, items.length - limit) : 0;
  const shown = hidden ? items.slice(0, limit) : items;
  return (
    <div>
      {title ? <h3 className={cx("mb-1.5 text-[0.82rem] font-bold tracking-[0.04em] uppercase", className)}>{title}</h3> : null}
      {items.length === 0 ? (
        <p className="m-0 text-sm text-ink-3">{t("deal.check.nothing")}</p>
      ) : (
        <Tag
          className={cx(
            "m-0 p-0 text-[0.92rem] leading-snug text-ink-2",
            ordered ? "md:columns-2 md:gap-x-8" : "grid gap-2",
          )}
          style={{ listStyle: "none" }}
        >
          {shown.map((x, i) => (
            <li
              key={i}
              className={cx(
                "flex gap-2.5",
                ordered && "mb-2 break-inside-avoid",
              )}
            >
              <span
                className={cx(
                  "w-4 flex-none font-display font-bold tabular-nums",
                  className,
                  ordered && "text-ink",
                )}
                aria-hidden="true"
              >
                {ordered ? i + 1 : mark}
              </span>
              <span className="min-w-0 break-words">{keepNumbers(x)}</span>
            </li>
          ))}
        </Tag>
      )}
      {limit && items.length > limit ? (
        <button
          type="button"
          className="mt-2 inline-flex min-h-10 items-center gap-1.5 rounded-pill border border-line px-3.5 text-[0.8rem] font-semibold text-ink hover:border-ink"
          aria-expanded={all}
          onClick={() => setAll((v) => !v)}
        >
          {all
            ? t("deal.check.less")
            : t("deal.check.more", { n: items.length - limit })}
          <Icon
            name="chevron-down"
            size={14}
            className={all ? "rotate-180" : undefined}
          />
        </button>
      ) : null}
    </div>
  );
}

/** Lime callout at the top: what the latest run closed compared with the previous one. */
function FixedCallout({ closed }: { closed: Finding[] }) {
  const t = useT();
  return (
    <section
      className="rounded-card-l border-[1.5px] border-ink bg-lime p-4 md:p-5"
      aria-labelledby="fixed-h"
    >
      <h2
        id="fixed-h"
        className="m-0 flex items-center gap-2.5 font-display text-[1.05rem] font-bold tracking-[-0.02em]"
      >
        <span
          className="grid h-8 w-8 flex-none place-items-center rounded-full bg-ink text-lime"
          aria-hidden="true"
        >
          <Icon name="check" size={18} />
        </span>
        {t("deal.check.fixedTitle", { n: closed.length })}
      </h2>
      <ul
        className="m-0 mt-3 grid gap-1.5 p-0 text-[0.92rem]"
        style={{ listStyle: "none" }}
      >
        {closed.map((f) => (
          <li key={f.key} className="flex min-w-0 items-start gap-2">
            <span className="mt-0.5 flex-none rounded-pill bg-ink px-2 py-0.5 font-display text-xs font-bold text-lime">
              {f.ruleCode}
            </span>
            <span className="min-w-0 break-words">{f.title}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Problems that appeared in this run and were not in the previous one. */
function NewSince({ opened }: { opened: Finding[] }) {
  const t = useT();
  return (
    <div className="notice notice-bad" role="status">
      <Icon name="alert" size={18} className="mt-0.5 flex-none" />
      <div className="min-w-0">
        <strong>{t("deal.check.newSince", { n: opened.length })}</strong>
        <ul className="m-0 mt-1 grid gap-1 p-0" style={{ listStyle: "none" }}>
          {opened.map((f) => (
            <li key={f.key} className="break-words">
              {t("deal.check.rule", { code: f.ruleCode })} · {f.title}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function CoverageBlock({
  coverage,
  runId,
}: {
  coverage: Coverage;
  runId: string;
}) {
  const t = useT();
  const [checks, setChecks] = useState<Record<number, boolean>>(() =>
    readManualChecks(runId),
  );
  const ticked = coverage.manualChecks.filter((_, i) => checks[i]).length;
  const toggle = (i: number) =>
    setChecks((c) => {
      const next = { ...c, [i]: !c[i] };
      writeManualChecks(runId, next);
      return next;
    });

  return (
    <Card as="section" aria-labelledby="cov2-h">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 id="cov2-h" className="h3">
          {t("deal.check.coverage")}
        </h2>
        <Badge tone={coverage.complete ? "ok" : "warn"}>
          {coverage.complete
            ? t("deal.check.complete")
            : t("deal.check.incomplete")}
        </Badge>
      </div>
      <div className="grid gap-5 md:grid-cols-2">
        <div className="grid content-start gap-2">
          <h3 className="h4">{t("deal.check.requiredDocs")}</h3>
          <ul className="m-0 grid p-0" style={{ listStyle: "none" }}>
            {byDocOrder(coverage.required).map((r) => (
              <li
                key={r.requiredDocumentId}
                className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-3 border-b border-line py-2.5 last:border-b-0"
              >
                <DocTypeIcon docType={r.docType} boxed size={16} className="ico-tile-s" />
                <div className="min-w-0">
                  <div className="text-[0.92rem] leading-tight font-semibold">
                    {t(`doctype.${r.docType}`)}
                  </div>
                  <div className="mt-0.5 line-clamp-2 text-[0.8rem] leading-snug break-words text-ink-3" title={r.description}>
                    «{r.description}»
                  </div>
                </div>
                <span className={cx("pill flex-none", r.present ? "pill-ok" : "pill-bad")}>
                  {r.present ? <Icon name="check" size={12} /> : <span className="dot" aria-hidden="true" />}
                  {r.present ? t("deal.check.present") : t("deal.required.noFile")}
                </span>
              </li>
            ))}
            {coverage.required.length === 0 && (
              <li className="text-sm text-ink-3">{t("deal.required.none")}</li>
            )}
          </ul>
          {coverage.missing.length > 0 && (
            <p className="m-0 text-sm font-semibold text-red-ink">
              {t("deal.check.missing", {
                list: coverage.missing.map((m) => t(`doctype.${m}`)).join(", "),
              })}
            </p>
          )}
          {coverage.notCovered.length > 0 && (
            <>
              <h3 className="h4 mt-3">{t("deal.check.notCovered")}</h3>
              <ul className="m-0 grid gap-1 pl-5 text-sm text-ink-2">
                {coverage.notCovered.map((n, i) => (
                  <li key={i}>
                    <strong>{t(`doctype.${n.docType}`)}</strong> — {n.reason}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
        <div className="grid content-start gap-2">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <h3 className="h4">{t("deal.check.manual")}</h3>
            {coverage.manualChecks.length > 0 ? (
              <span className="text-[0.85rem] font-semibold text-ink-3 tabular-nums">
                {t("deal.check.manualCount", { a: ticked, b: coverage.manualChecks.length })}
              </span>
            ) : null}
          </div>
          {coverage.manualChecks.length === 0 ? (
            <p className="m-0 text-sm text-ink-3">{t("deal.check.nothing")}</p>
          ) : (
            <ul className="m-0 grid p-0" style={{ listStyle: "none" }}>
              {coverage.manualChecks.map((m, i) => (
                <li key={i} className="border-b border-line last:border-b-0">
                  {/* the whole row is the label (≥ 44 px); the box is the kit's: ink ring, lime with a check when ticked */}
                  <label className="-mx-2 flex min-h-11 cursor-pointer items-start gap-3 rounded-field px-2 py-2.5 text-[0.92rem] leading-snug hover:bg-bg-2">
                    <input type="checkbox" className="peer sr-only" checked={!!checks[i]} onChange={() => toggle(i)} />
                    <span
                      className={cx(
                        "grid h-6 w-6 flex-none place-items-center rounded-[0.45rem] border-[1.5px] border-ink transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-blue peer-focus-visible:ring-offset-2",
                        checks[i] ? "bg-lime" : "bg-paper",
                      )}
                      aria-hidden="true"
                    >
                      {checks[i] ? <Icon name="check" size={14} /> : null}
                    </span>
                    <span className={cx("min-w-0 pt-0.5", checks[i] && "text-ink-3 line-through")}>{m}</span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          <p className="m-0 text-xs text-ink-3">{t("deal.check.manualHint")}</p>
        </div>
      </div>
    </Card>
  );
}

function RunHistory({
  runs,
  selectedId,
  onSelect,
}: {
  runs: CheckRun[] | null;
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  const t = useT();
  if (!runs || runs.length === 0) return null;
  return (
    <Card as="section" aria-labelledby="hist-h">
      <h2 id="hist-h" className="h3 mb-3">
        {t("deal.check.history")}
      </h2>
      <ul className="m-0 grid gap-2 p-0" style={{ listStyle: "none" }}>
        {runs.map((r, i) => {
          const c = runCounters(r);
          const selected = r.id === selectedId;
          return (
            <li key={r.id}>
              <button
                type="button"
                onClick={() => onSelect(r.id)}
                aria-current={selected ? "true" : undefined}
                className={cx(
                  "flex w-full flex-wrap items-center gap-2 rounded-field border p-3 text-left transition-colors",
                  selected
                    ? "border-ink bg-bg-2"
                    : "border-line hover:border-ink",
                )}
              >
                <span className="font-display text-sm font-bold">
                  #{runs.length - i}
                </span>
                <span className="text-sm tabular-nums">
                  {runDateTime(r.createdAt)}
                </span>
                {i === 0 ? (
                  <Badge tone="lime">{t("deal.check.latest")}</Badge>
                ) : null}
                {r.stale ? (
                  <Badge tone="warn">{t("deal.check.staleShort")}</Badge>
                ) : null}
                {r.status === "error" ? (
                  <Badge tone="bad">{t("processing.error")}</Badge>
                ) : null}
                <span className="ml-auto flex flex-wrap gap-1.5">
                  <span
                    className="pill pill-bad"
                    title={t("status.discrepancy")}
                  >
                    <span className="dot" aria-hidden="true" />
                    {c.discrepancy}
                  </span>
                  <span
                    className="pill pill-warn"
                    title={t("status.needs_review")}
                  >
                    <span className="dot" aria-hidden="true" />
                    {c.needs_review}
                  </span>
                  <span className="pill pill-ok" title={t("status.ok")}>
                    <span className="dot" aria-hidden="true" />
                    {c.ok}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
