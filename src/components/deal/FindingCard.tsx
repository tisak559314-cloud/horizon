"use client";
import Link from "next/link";
import { RULE_CATALOG } from "@/lib/engine/catalog";
import { fieldName } from "@/lib/engine/messages";
import { useI18n } from "@/lib/i18n";
import type { Finding, FindingRef, Lang } from "@/lib/types";
import { SeverityDot, StatusPill } from "@/components/ui/StatusPill";
import { Icon } from "@/components/ui/Icon";
import { cx } from "@/components/ui/utils";
import { formatValue, keepNumbers, uniqueRefs } from "./helpers";

type T = (k: string, v?: Record<string, string | number>) => string;

export function ruleTitle(code: string, lang: Lang): string | null {
  return RULE_CATALOG.find((r) => r.code === code)?.title[lang] ?? null;
}

/** "PL-01 v1 · стр. 3 · строка 7" */
export function refPlace(ref: FindingRef, t: T): string {
  return [
    ref.docLabel,
    ref.page != null ? t("deal.check.page", { n: ref.page }) : null,
    ref.itemKey ? t("deal.check.line", { n: ref.itemKey }) : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** What the referenced value means: localized field name (+ line) and the normalized value. */
export function refMeaning(ref: FindingRef, t: T, lang: Lang): string {
  const name = ref.field ? fieldName(ref.field, lang) : null;
  const v =
    ref.value !== null && ref.value !== undefined
      ? formatValue(ref.value, lang, {
          yes: t("common.yes"),
          no: t("common.no"),
        })
      : null;
  if (name && v) return `${name[0].toUpperCase()}${name.slice(1)}: ${v}`;
  return name ? `${name[0].toUpperCase()}${name.slice(1)}` : (v ?? "—");
}

/** Link target for a ref: the document version viewer, LC refs → the LC document. */
export function refHref(
  ref: FindingRef,
  dealId: string,
  lcDocId: string | null,
): string | null {
  const id = ref.documentVersionId ?? (ref.docType === "LC" ? lcDocId : null);
  return id
    ? `/deals/${encodeURIComponent(dealId)}/documents/${encodeURIComponent(id)}`
    : null;
}

/**
 * Open finding card as on spec p.17: dark header (number, rule, title, document, responsible),
 * refs table «Открыть источник | Что найдено | Что это означает», LC requirement quote, recommended action.
 */
export function FindingCard({
  finding: f,
  index,
  runDate,
  dealId,
  lcDocId,
}: {
  finding: Finding;
  index: number;
  runDate: string;
  dealId: string;
  lcDocId: string | null;
}) {
  const { t, lang } = useI18n();
  const docs = [
    ...new Set(f.refs.filter((r) => r.docType !== "LC").map((r) => r.docLabel)),
  ];
  const rt = ruleTitle(f.ruleCode, lang);
  const num = String(index + 1).padStart(2, "0");

  return (
    <article
      id={`finding-${f.key}`}
      className="scroll-mt-28 overflow-hidden rounded-card-l border-[1.5px] border-ink bg-paper"
      aria-labelledby={`f-${f.id}`}
    >
      <header className="grid gap-2.5 bg-dark p-4 text-white md:p-6">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-display text-xs font-bold tracking-[0.08em] text-white/70 uppercase">
            <span>{t("deal.check.findingNo", { n: num })}</span>
            <span aria-hidden="true">/</span>
            <span className="tabular-nums">{runDate}</span>
            <span aria-hidden="true">/</span>
            <span
              className={
                f.status === "discrepancy" ? "text-lime" : "text-amber"
              }
            >
              {f.status === "discrepancy"
                ? t("deal.check.actionNeeded")
                : t("deal.check.reviewNeeded")}
            </span>
          </div>
          <span className="flex items-center gap-2">
            <SeverityDot severity={f.severity} />
            <StatusPill status={f.status} />
          </span>
        </div>
        <h3 id={`f-${f.id}`} className="h3 text-white">
          {keepNumbers(f.title)}
        </h3>
        <ul
          className="m-0 flex flex-wrap items-center gap-x-4 gap-y-1.5 p-0 text-[0.88rem] text-white/80"
          style={{ listStyle: "none" }}
        >
          <li className="flex items-center gap-2">
            <span className="rounded-pill bg-lime px-2.5 py-0.5 font-display text-xs font-bold text-ink">
              {t("deal.check.rule", { code: f.ruleCode })}
            </span>
            {rt ? <span>{rt}</span> : null}
          </li>
          {docs.length > 0 ? (
            <li className="flex min-w-0 items-center gap-1.5">
              <Icon name="file" size={14} className="flex-none opacity-70" />
              <span className="min-w-0 break-words">{docs.join(", ")}</span>
            </li>
          ) : null}
          {f.responsible ? (
            <li
              className="flex items-center gap-1.5"
              title={t("deal.check.responsible", {
                who: t(`role.${f.responsible}`),
              })}
            >
              <Icon name="user" size={14} className="flex-none opacity-70" />
              <span className="sr-only">
                {t("deal.check.responsible", { who: "" })}
              </span>
              {t(`role.${f.responsible}`)}
            </li>
          ) : null}
        </ul>
      </header>

      <div className="grid gap-4 p-4 md:p-6">
        <p className="m-0 text-ink-2">{keepNumbers(f.message)}</p>

        {f.refs.length > 0 && (
          <RefsTable refs={f.refs} dealId={dealId} lcDocId={lcDocId} />
        )}

        {f.requirementQuote ? (
          <figure className="m-0 rounded-field border-l-4 border-ink bg-bg-2 p-3">
            <figcaption className="mb-1 text-xs font-semibold tracking-wide text-ink-3 uppercase">
              {t("deal.check.requirement")}
            </figcaption>
            <blockquote className="m-0 font-mono text-[0.82rem] break-words">
              {f.requirementQuote}
            </blockquote>
          </figure>
        ) : null}

        {f.details?.reason && typeof f.details.reason === "string" ? (
          <p className="m-0 text-sm text-ink-3">
            {t("deal.check.reason")}: {keepNumbers(f.details.reason)}
          </p>
        ) : null}

        {f.action ? (
          <div className="flex gap-3 rounded-card border-[1.5px] border-ink bg-lime p-3.5 md:p-4">
            <span
              className="grid h-7 w-7 flex-none place-items-center rounded-full bg-ink text-lime"
              aria-hidden="true"
            >
              <Icon name="arrow-right" size={14} />
            </span>
            <p className="m-0 min-w-0 text-[0.95rem] leading-snug">
              <strong>{t("deal.check.recommended")}.</strong> {keepNumbers(f.action)}
            </p>
          </div>
        ) : null}
      </div>
    </article>
  );
}

export function RefsTable({
  refs: allRefs,
  dealId,
  lcDocId,
}: {
  refs: FindingRef[];
  dealId: string;
  lcDocId: string | null;
}) {
  const { t, lang } = useI18n();
  const refs = uniqueRefs(allRefs);
  return (
    <div>
      {/* table ≥ 640px */}
      <table className="hidden w-full border-collapse text-sm sm:table">
        <thead>
          <tr className="border-b border-line text-left text-xs tracking-wide text-ink-3 uppercase">
            <th scope="col" className="py-2 pr-3 font-semibold">
              {t("deal.check.colSource")}
            </th>
            <th scope="col" className="py-2 pr-3 font-semibold">
              {t("deal.check.colFound")}
            </th>
            <th scope="col" className="py-2 font-semibold">
              {t("deal.check.colMeaning")}
            </th>
          </tr>
        </thead>
        <tbody>
          {refs.map((r, i) => {
            const href = refHref(r, dealId, lcDocId);
            return (
              <tr
                key={i}
                className="border-b border-line align-top last:border-b-0"
              >
                <td className="py-2.5 pr-3">
                  {href ? (
                    <Link
                      href={href}
                      className="-my-2 inline-flex min-h-10 items-center gap-1 font-semibold text-blue hover:underline"
                    >
                      {refPlace(r, t)}
                      <Icon name="arrow-up-right" size={14} />
                    </Link>
                  ) : (
                    <span className="font-semibold">{refPlace(r, t)}</span>
                  )}
                </td>
                <td className="py-2.5 pr-3 font-mono text-[0.8rem] break-words">
                  {r.quote ?? "—"}
                </td>
                <td className="py-2.5 tabular-nums">
                  {refMeaning(r, t, lang)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {/* cards < 640px */}
      <ul
        className="m-0 grid gap-2 p-0 sm:hidden"
        style={{ listStyle: "none" }}
      >
        {refs.map((r, i) => {
          const href = refHref(r, dealId, lcDocId);
          return (
            <li
              key={i}
              className={cx("rounded-field border border-line p-3 text-sm")}
            >
              {href ? (
                <Link
                  href={href}
                  className="-my-2.5 inline-flex min-h-10 items-center gap-1 font-semibold text-blue"
                >
                  {refPlace(r, t)}
                  <Icon name="arrow-up-right" size={14} />
                </Link>
              ) : (
                <span className="font-semibold">{refPlace(r, t)}</span>
              )}
              {r.quote ? (
                <div className="mt-1 font-mono text-[0.8rem] break-words">
                  {r.quote}
                </div>
              ) : null}
              <div className="mt-1 text-ink-2 tabular-nums">
                {refMeaning(r, t, lang)}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Compact row for ok / not_applicable findings. */
export function FindingRow({ finding: f }: { finding: Finding }) {
  const { lang } = useI18n();
  const rt = ruleTitle(f.ruleCode, lang);
  return (
    <li className="grid gap-1 border-b border-line py-3 last:border-b-0">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-pill border border-line bg-bg-2 px-2 py-0.5 font-display text-xs font-bold">
          {f.ruleCode}
        </span>
        <StatusPill status={f.status} />
        <span className="font-semibold">{keepNumbers(f.title)}</span>
        {rt ? <span className="text-sm text-ink-3">· {rt}</span> : null}
      </div>
      <p className="m-0 text-sm text-ink-2">{keepNumbers(f.message)}</p>
      {f.details?.reason && typeof f.details.reason === "string" ? (
        <p className="m-0 text-xs text-ink-3">{f.details.reason}</p>
      ) : null}
    </li>
  );
}
