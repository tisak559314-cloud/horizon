"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { api } from "@/lib/api-client";
import { fmtDate, translate, useI18n } from "@/lib/i18n";
import type {
  CheckRun,
  DealDetail,
  FindingStatus,
  Lang,
  RunDiff,
} from "@/lib/types";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { EmptyState } from "@/components/ui/EmptyState";
import { Logo } from "@/components/ui/Logo";
import { LoadingBlock } from "@/components/ui/Spinner";
import { cx } from "@/components/ui/utils";
import { RequireAuth } from "@/components/shell/RequireAuth";
import { tashkentParts } from "@/components/shell/format";
import { refMeaning, refPlace, ruleTitle } from "@/components/deal/FindingCard";
import {
  byDocOrder,
  cssContentString,
  cssPageCounter,
  groupPassedByRule,
  keepNumbers,
  prettyModel,
  readManualChecks,
  repeats,
  sortFindings,
  uniqueRefs,
} from "@/components/deal/helpers";
import { errText } from "@/components/deal/useDeal";

const STATUSES: FindingStatus[] = [
  "discrepancy",
  "needs_review",
  "ok",
  "not_applicable",
];
const PILL: Record<FindingStatus, string> = {
  ok: "pill-ok",
  discrepancy: "pill-bad",
  needs_review: "pill-warn",
  not_applicable: "pill-na",
};
const TOP: Record<FindingStatus, string> = {
  ok: "border-t-mint",
  discrepancy: "border-t-red",
  needs_review: "border-t-amber",
  not_applicable: "border-t-[#c9ccd6]",
};
const cell = "border border-[#c9ccd6] px-2 py-1.5 align-top";


export default function ReportPage() {
  return (
    <RequireAuth>
      <Report />
    </RequireAuth>
  );
}

function Report() {
  const { t: tUi } = useI18n();
  const params = useParams<{ id: string; runId: string }>();
  const [detail, setDetail] = useState<DealDetail | null>(null);
  const [run, setRun] = useState<{
    run: CheckRun;
    diff: RunDiff | null;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [manual, setManual] = useState<Record<number, boolean>>({});

  useEffect(() => {
    let alive = true;
    Promise.all([
      api<DealDetail>(`/api/deals/${encodeURIComponent(params.id)}`),
      api<{ run: CheckRun; diff: RunDiff | null }>(
        `/api/runs/${encodeURIComponent(params.runId)}`,
      ),
    ]).then(
      ([d, r]) => {
        if (!alive) return;
        setDetail(d);
        setRun(r);
        setManual(readManualChecks(r.run.id));
      },
      (e) => alive && setError(errText(e, tUi("common.error"))),
    );
    return () => {
      alive = false;
    };
  }, [params.id, params.runId, tUi]);

  // the report is printed in the deal's report language (findings are generated in it too)
  const lang: Lang = detail?.deal.reportLanguage ?? "ru";
  const t = useMemo(
    () => (k: string, v?: Record<string, string | number>) =>
      translate(lang, k, v),
    [lang],
  );

  if (error)
    return (
      <div className="page py-10">
        <EmptyState
          title={tUi("common.error")}
          text={error}
          action={
            <Button
              href={`/deals/${encodeURIComponent(params.id)}?tab=check`}
              icon="arrow-left"
            >
              {tUi("deal.report.back")}
            </Button>
          }
        />
      </div>
    );
  if (!detail || !run)
    return <LoadingBlock label={tUi("common.loading")} minHeight={360} />;

  const r = run.run;
  const result = r.result;
  const created = tashkentParts(r.createdAt);
  const inputs = byDocOrder(
    r.inputVersionIds
      .map((id) => detail.documents.find((d) => d.id === id))
      .filter((d): d is NonNullable<typeof d> => !!d),
  );
  const findings = result ? sortFindings(result.findings) : [];
  const open = findings.filter(
    (f) => f.status === "discrepancy" || f.status === "needs_review",
  );
  const passed = findings.filter(
    (f) => f.status !== "discrepancy" && f.status !== "needs_review",
  );
  // the verdict lists leave out what the finding cards, the manual checklist and the final line already say
  const shown = result
    ? [...open.flatMap((f) => [f.title, f.message, f.action ?? ""]), ...result.coverage.manualChecks, result.finalLine]
    : [];
  const cons = r.aiSummary ? r.aiSummary.cons.filter((c) => !repeats(c, shown)) : [];
  const recs = r.aiSummary
    ? r.aiSummary.recommendations.filter((x) => !repeats(x, [...shown, ...r.aiSummary!.cons], 0.55))
    : [];
  const lcNumber =
    detail.deal.lcNumber ?? detail.effectiveTerms?.lcNumber ?? "—";
  const nOk = passed.filter((f) => f.status === "ok").length;
  const nNa = passed.length - nOk;
  // one heading carries the counts («Совпадает (25)»); the toggle under it only says what it opens
  const passedHeading = [t("deal.report.passedH", { n: nOk }), ...(nNa ? [t("deal.report.naH", { n: nNa })] : [])].join(" · ");
  const runDate = `${fmtDate(created.day)} ${created.time}`;
  const h2 =
    "m-0 mb-2.5 font-display text-[1.02rem] font-bold tracking-[-0.02em] print:text-[14px]";
  const exact = "[print-color-adjust:exact] [-webkit-print-color-adjust:exact]";

  return (
    <div className="page pb-12 print:pb-0">
      <div className="no-print flex flex-wrap items-center justify-between gap-3 py-5">
        <Link
          href={`/deals/${encodeURIComponent(params.id)}?tab=check`}
          className="-ml-1 inline-flex min-h-10 w-fit items-center gap-1.5 rounded-full px-1 text-sm font-semibold text-ink-3 hover:text-ink"
        >
          <Icon name="arrow-left" size={18} />
          {tUi("deal.report.back")}
        </Link>
        <Button variant="dark" icon="print" onClick={() => window.print()}>
          {tUi("deal.report.print")}
        </Button>
      </div>

      {/* paper: A4 with even margins; headings stay with what follows, table rows, list items and finding cards are
          not split (whole sections may break); every sheet carries the LC number and «стр. N из M» at the bottom,
          so loose sheets can be put back together */}
      <style>{`@media print {
  @page {
    size: A4; margin: 14mm 14mm 18mm;
    @bottom-left { content: ${cssContentString(`${lcNumber} · ${t("deal.report.title")}`)}; font: 9px/1.2 sans-serif; color: #5c6172; }
    @bottom-right { content: ${cssPageCounter(t("deal.report.pageOf"))}; font: 9px/1.2 sans-serif; color: #5c6172; }
  }
  .report h2, .report h3 { break-after: avoid; }
  .report tr, .report li, .report article article { break-inside: avoid; }
  .report thead { display: table-header-group; }
}`}</style>
      {/* A4 sheet on screen; on paper the sheet is the page (margins come from @page) */}
      <article
        className="report mx-auto max-w-[210mm] rounded-card-l bg-white p-5 text-[13px] leading-snug text-ink shadow-card sm:p-8 md:p-12 print:max-w-none print:rounded-none print:p-0 print:text-[12px] print:shadow-none"
        lang={lang}
      >
        <header className="grid gap-5 border-b-2 border-ink pb-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end print:grid-cols-[minmax(0,1fr)_auto]">
          <div className="grid min-w-0 gap-2">
            <Logo />
            <h1 className="m-0 font-display text-[1.45rem] leading-[1.1] font-extrabold tracking-[-0.03em] print:text-[20px]">
              {t("deal.report.title")}
            </h1>
            <div className="text-[13px] text-ink-2">
              {detail.deal.title}
              {detail.deal.bankName ? ` · ${detail.deal.bankName}` : ""}
            </div>
          </div>
          <dl className="m-0 grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-[12px]">
            <dt className="text-ink-3">LC</dt>
            <dd className="m-0 font-semibold">{lcNumber}</dd>
            <dt className="text-ink-3">{t("deal.report.runDate")}</dt>
            <dd className="m-0 font-semibold tabular-nums">{runDate}</dd>
            <dt className="text-ink-3">{t("deal.report.rules")}</dt>
            <dd className="m-0 font-semibold">{r.rulesVersion}</dd>
          </dl>
        </header>

        {r.stale && (
          <p
            className={cx(
              "mt-4 mb-0 rounded-field bg-amber-soft p-2.5 text-[12px] font-semibold",
              exact,
            )}
          >
            {t("deal.check.stale")}
          </p>
        )}

        {result && (
          <section className="mt-6 break-inside-avoid">
            <h2 className={h2}>{t("deal.check.summary")}</h2>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 print:grid-cols-4">
              {STATUSES.map((s) => (
                <div
                  key={s}
                  className={cx(
                    "rounded-field border border-[#c9ccd6] border-t-4 px-3 py-2.5",
                    TOP[s],
                    exact,
                  )}
                >
                  <div className="font-display text-[1.5rem] leading-none font-extrabold tabular-nums">
                    {result.summary[s]}
                  </div>
                  <div className="mt-1 text-[12px] font-semibold text-ink-2">
                    {t(`status.${s}`)}
                  </div>
                </div>
              ))}
            </div>
            <p className="m-0 mt-2.5 text-[12px] text-ink-2">
              {result.coverage.complete ? "✓ " : "✗ "}
              {result.coverage.complete
                ? t("deal.check.complete")
                : t("deal.check.incomplete")}
            </p>
          </section>
        )}

        {r.aiSummary && (
          // the conclusion comes right after the counts — on paper it starts on page 1; the section may break
          // between its lists, only the heading with its first line is kept together
          <section className="mt-6">
            <div className="break-inside-avoid">
              <h2 className={h2}>
                {t("deal.report.verdict")}: {t(`verdict.${r.aiSummary.verdict}`)}
              </h2>
              <p className="m-0 mb-3 text-[14px] font-semibold">
                {r.aiSummary.headline}
              </p>
            </div>
            <div className={cx("grid gap-4", cons.length > 0 && "sm:grid-cols-2 print:grid-cols-2")}>
              {cons.length > 0 ? (
                <div>
                  <h3 className="m-0 mb-1 text-[12px] font-bold tracking-wide uppercase">
                    {t("deal.report.cons")}
                  </h3>
                  <ul className="m-0 grid list-disc gap-0.5 pl-4 marker:text-ink-3">
                    {cons.map((x, i) => (
                      <li key={i}>{keepNumbers(x)}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <div>
                <h3 className="m-0 mb-1 text-[12px] font-bold tracking-wide uppercase">
                  {t("deal.report.pros")}
                </h3>
                <ul className="m-0 grid list-disc gap-0.5 pl-4 marker:text-ink-3">
                  {r.aiSummary.pros.map((x, i) => (
                    <li key={i}>{x}</li>
                  ))}
                </ul>
              </div>
            </div>
            {recs.length > 0 && (
              <>
                <h3 className="m-0 mt-3 mb-1 text-[12px] font-bold tracking-wide uppercase">
                  {t("deal.check.todo")}
                </h3>
                <ol className="m-0 grid list-decimal gap-0.5 pl-5 marker:font-semibold">
                  {recs.map((x, i) => (
                    <li key={i}>{x}</li>
                  ))}
                </ol>
              </>
            )}
            <p className="m-0 mt-2 text-[12px] text-ink-3">
              {r.aiSummary.generatedBy === "ai"
                ? t("deal.check.byAi", {
                    model: prettyModel(r.aiSummary.model),
                  })
                : t("deal.check.byRules")}
            </p>
          </section>
        )}

        <section className="mt-6 break-inside-avoid">
          <h2 className={h2}>{t("deal.report.inputs")}</h2>
          <table className="w-full border-collapse text-[12px]">
            <tbody>
              {detail.lc && (
                <tr className="border-b border-[#e1e3ea]">
                  <td className="w-[42%] py-1.5 pr-3 text-ink-3">
                    {t("doctype.LC")}
                  </td>
                  <td className="py-1.5 font-semibold">
                    {lcNumber} ·{" "}
                    {detail.lc.confirmed
                      ? t("deal.terms.confirmed")
                      : t("deal.terms.unconfirmedShort")}
                  </td>
                </tr>
              )}
              {inputs.map((d) => (
                <tr
                  key={d.id}
                  className="border-b border-[#e1e3ea] last:border-b-0"
                >
                  <td className="py-1.5 pr-3 text-ink-3">
                    {t(`doctype.${d.docType}`)}
                  </td>
                  <td className="py-1.5 font-semibold">
                    {d.label} v{d.version}
                    {d.superseded ? ` (${t("deal.docs.superseded")})` : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        {run.diff &&
          (run.diff.closed.length > 0 || run.diff.opened.length > 0) && (
            <section className="mt-6 break-inside-avoid">
              <h2 className={h2}>{t("deal.check.diffTitle")}</h2>
              <p className="m-0">
                {t("deal.check.closed", { n: run.diff.closed.length })} ·{" "}
                {t("deal.check.opened", { n: run.diff.opened.length })}
              </p>
              {run.diff.closed.length > 0 && (
                <ul className="m-0 mt-1 list-disc pl-5">
                  {run.diff.closed.map((f) => (
                    <li key={f.key}>
                      <s>
                        {t("deal.check.rule", { code: f.ruleCode })} · {f.title}
                      </s>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

        {result && (
          <section className="mt-6">
            <h2 className={h2}>
              {open.length
                ? t("deal.check.openTitle", { n: open.length })
                : t("deal.check.noOpen")}
            </h2>
            <div className="grid gap-3">
              {open.map((f, i) => (
                <article
                  key={f.id}
                  className="break-inside-avoid overflow-hidden rounded-field border-[1.5px] border-ink"
                >
                  <header
                    className={cx(
                      // on paper: white with an ink rule instead of a solid black block (toner)
                      "grid gap-1 bg-ink px-3.5 py-2.5 text-white print:border-b-[1.5px] print:border-ink print:bg-white print:text-ink",
                      exact,
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] font-semibold text-white/75 print:text-ink-2">
                      <span>
                        {t("deal.check.findingNo", {
                          n: String(i + 1).padStart(2, "0"),
                        })}{" "}
                        · {t("deal.check.rule", { code: f.ruleCode })}
                        {ruleTitle(f.ruleCode, lang)
                          ? ` · ${ruleTitle(f.ruleCode, lang)}`
                          : ""}
                        {f.responsible
                          ? ` · ${t(`role.${f.responsible}`)}`
                          : ""}
                      </span>
                      <span className={cx("pill", PILL[f.status], exact)}>
                        {t(`status.${f.status}`)}
                      </span>
                    </div>
                    <div className="font-display text-[15px] font-bold tracking-[-0.01em]">
                      {keepNumbers(f.title)}
                    </div>
                  </header>
                  <div className="grid gap-2.5 p-3.5">
                    <p className="m-0">{keepNumbers(f.message)}</p>
                    {f.refs.length > 0 ? (
                      <table className="w-full border-collapse text-[12px] max-sm:block">
                        <thead className="max-sm:hidden">
                          <tr className="border-b border-[#c9ccd6] text-left text-ink-3">
                            <th scope="col" className="py-1 pr-2 font-semibold">
                              {t("deal.report.colRefs")}
                            </th>
                            <th scope="col" className="py-1 pr-2 font-semibold">
                              {t("deal.check.colFound")}
                            </th>
                            <th scope="col" className="py-1 font-semibold">
                              {t("deal.check.colMeaning")}
                            </th>
                          </tr>
                        </thead>
                        <tbody className="max-sm:block">
                          {uniqueRefs(f.refs).map((ref, k) => (
                            <tr
                              key={k}
                              className="border-b border-[#e1e3ea] align-top last:border-b-0 max-sm:grid max-sm:gap-0.5 max-sm:py-2"
                            >
                              <td className="py-1.5 pr-2 font-semibold max-sm:block max-sm:py-0">
                                {refPlace(ref, t)}
                              </td>
                              {/* phones: each source is a small block, the column names become labels */}
                              <td className="py-1.5 pr-2 break-words max-sm:block max-sm:py-0">
                                <span className="text-ink-3 sm:hidden">{t("deal.check.colFound")}: </span>
                                <span className="font-mono">{ref.quote ?? "—"}</span>
                              </td>
                              <td className="py-1.5 tabular-nums max-sm:block max-sm:py-0">
                                <span className="text-ink-3 sm:hidden">{t("deal.check.colMeaning")}: </span>
                                {refMeaning(ref, t, lang)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : null}
                    {f.requirementQuote ? (
                      <p className="m-0 border-l-[3px] border-ink pl-2.5 font-mono text-[12px] text-ink-2">
                        {t("deal.check.requirement")}: «{f.requirementQuote}»
                      </p>
                    ) : null}
                    {f.action ? (
                      <p
                        className={cx(
                          "m-0 rounded-field bg-lime px-3 py-2",
                          exact,
                        )}
                      >
                        <strong>{t("deal.check.recommended")}.</strong>{" "}
                        {f.action}
                      </p>
                    ) : null}
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        {result && passed.length > 0 && (
          <section className="mt-6">
            <h2 className={h2}>
              {passedHeading}
            </h2>
            {/* screen: the full table behind a toggle — the bank reader gets to the checklist and signature first */}
            <details className="group print:hidden">
              <summary className="-ml-1 inline-flex min-h-10 cursor-pointer list-none flex-wrap items-center gap-x-2 rounded-pill px-1 text-[12px] font-semibold text-ink-2 hover:text-ink [&::-webkit-details-marker]:hidden">
                <Icon name="chevron-down" size={16} className="transition-transform group-open:rotate-180" />
                {t("deal.report.showTable")}
              </summary>
              <div className="mt-2">
            {/* phones: one block per rule — code, name and status on a line, the text under them at full width */}
            <table className="w-full border-collapse text-[12px] max-sm:block max-sm:border-t max-sm:border-[#c9ccd6]">
              <thead className="max-sm:hidden">
                <tr className={cx("bg-bg-2 text-left", exact)}>
                  <th scope="col" className={cell}>
                    {t("deal.report.colRule")}
                  </th>
                  <th scope="col" className={cell}>
                    {t("deal.report.colFinding")}
                  </th>
                  <th
                    scope="col"
                    className={cx(
                      cell,
                      "hidden sm:table-cell print:table-cell",
                    )}
                  >
                    {t("deal.report.colDocs")}
                  </th>
                </tr>
              </thead>
              <tbody className="max-sm:block">
                {passed.map((f) => (
                  <tr key={f.id} className="break-inside-avoid max-sm:block max-sm:border-b max-sm:border-[#e1e3ea] max-sm:py-2.5">
                    <td className={cx(cell, "w-[5.5rem] max-sm:flex max-sm:w-auto max-sm:flex-wrap max-sm:items-center max-sm:gap-x-2 max-sm:border-0 max-sm:p-0")}>
                      <strong className="tabular-nums">{f.ruleCode}</strong>
                      <div className="text-ink-3">
                        {ruleTitle(f.ruleCode, lang)}
                      </div>
                      <span
                        className={cx(
                          "pill mt-1 min-h-0 px-2 py-0.5 max-sm:mt-0 max-sm:ml-auto",
                          PILL[f.status],
                          exact,
                        )}
                      >
                        {t(`status.${f.status}`)}
                      </span>
                    </td>
                    <td className={cx(cell, "max-sm:mt-1 max-sm:block max-sm:border-0 max-sm:p-0")}>
                      <strong>{f.title}</strong>
                      <div className="text-ink-2">{f.message}</div>
                      <div className="mt-1 text-ink-3 sm:hidden print:hidden">
                        {docList(f)}
                      </div>
                    </td>
                    <td
                      className={cx(
                        cell,
                        "hidden w-[30%] text-ink-2 sm:table-cell print:table-cell",
                      )}
                    >
                      {docList(f) || "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
              </div>
            </details>
            {/* paper: one line per rule with the documents it covered and where — not one line per finding */}
            <div className="hidden print:block">
              <ul className="m-0 grid gap-0.5 p-0 text-[12px] leading-snug" style={{ listStyle: "none" }}>
                {groupPassedByRule(passed).map((g) => (
                  <li key={g.ruleCode} className="break-inside-avoid pl-7 -indent-7">
                    <strong className="inline-block w-7 indent-0 tabular-nums">{g.ruleCode}</strong>
                    {ruleTitle(g.ruleCode, lang) || g.title}
                    {g.status === "not_applicable" ? (
                      <span className="text-ink-3"> · {t("status.not_applicable").toLowerCase()}</span>
                    ) : null}
                    {g.docs.length > 0 ? (
                      <span className="text-ink-2">
                        {" — "}
                        {g.docs
                          .map((d) => (d.page != null ? `${d.label} (${t("deal.check.page", { n: d.page })})` : d.label))
                          .join(", ")}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          </section>
        )}

        {result && (
          <section className="mt-6 grid gap-5 sm:grid-cols-2 print:grid-cols-2">
            <div className="break-inside-avoid">
              <h2 className={h2}>{t("deal.check.coverage")}</h2>
              <ul
                className="m-0 grid gap-0.5 p-0"
                style={{ listStyle: "none" }}
              >
                {result.coverage.required.map((c) => (
                  <li key={c.requiredDocumentId} className="flex gap-2">
                    <span aria-hidden="true" className="w-4 font-bold">
                      {c.present ? "✓" : "✗"}
                    </span>
                    <span>{t(`doctype.${c.docType}`)}</span>
                  </li>
                ))}
              </ul>
              {result.coverage.missing.length > 0 && (
                <p className="m-0 mt-1 font-semibold">
                  {t("deal.check.missing", {
                    list: result.coverage.missing
                      .map((m) => t(`doctype.${m}`))
                      .join(", "),
                  })}
                </p>
              )}
              {result.coverage.notCovered.length > 0 && (
                <>
                  <h3 className="m-0 mt-2 mb-1 text-[12px] font-bold uppercase">
                    {t("deal.check.notCovered")}
                  </h3>
                  <ul className="m-0 list-disc pl-5">
                    {result.coverage.notCovered.map((n, i) => (
                      <li key={i}>
                        {t(`doctype.${n.docType}`)} — {n.reason}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
            <div className="break-inside-avoid">
              <h2 className={h2}>{t("deal.check.manual")}</h2>
              {result.coverage.manualChecks.length === 0 ? (
                <p className="m-0">—</p>
              ) : (
                <ul
                  className="m-0 grid gap-1 p-0"
                  style={{ listStyle: "none" }}
                >
                  {result.coverage.manualChecks.map((m, i) => (
                    <li key={i} className="flex gap-2">
                      <span aria-hidden="true" className="font-mono">
                        {manual[i] ? "☑" : "☐"}
                      </span>
                      <span>{m}</span>
                      <span className="sr-only">
                        {manual[i]
                          ? t("deal.report.checked")
                          : t("deal.report.unchecked")}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        )}

        {result && (
          <p
            className={cx(
              "mt-6 mb-0 break-inside-avoid rounded-field border-2 border-ink p-3.5 font-display text-[14px] leading-snug font-bold",
              open.length === 0 && "bg-lime",
              exact,
            )}
          >
            {result.finalLine}
          </p>
        )}

        <footer className="mt-8 break-inside-avoid border-t border-[#c9ccd6] pt-4 text-[12px] text-ink-3">
          <div className="mb-5 grid grid-cols-2 gap-6 text-ink-2">
            {["deal.report.preparedBy", "deal.report.signDate"].map((k) => (
              <div key={k}>
                <div className="h-7 border-b border-ink" />
                <div className="mt-1">{t(k)}</div>
              </div>
            ))}
          </div>
          <p className="m-0 font-semibold text-ink">
            {t("deal.report.disclaimer")}
          </p>
          <p className="m-0 mt-1">
            {t("deal.report.generated", { date: runDate })}
          </p>
        </footer>
      </article>
    </div>
  );

  function docList(f: (typeof findings)[number]): string {
    return [...new Set(uniqueRefs(f.refs).map((x) => refPlace(x, t)))].join(
      "; ",
    );
  }
}
