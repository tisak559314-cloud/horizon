"use client";
/**
 * /rules — catalog of checks 01–18 (engine RULE_CATALOG, spec p.13–14), status legend (p.17), UCP 600 notes (p.8), limits (p.3).
 * Search + category chips filter the list. Each rule carries its weight: «Критично» for the rules whose findings the
 * engine marks critical (LC version, document set, currency, LC limit, shipment date, presentation), «Важно» otherwise.
 * Desktop: full cards. Phones: one compact list per category — number, title, weight and one line; a tap opens it.
 */
import { useEffect, useMemo, useState } from "react";
import { cx } from "@/components/ui/utils";
import { RULE_CATALOG } from "@/lib/engine";
import { useI18n } from "@/lib/i18n";
import type { FindingStatus } from "@/lib/types";
import { Card } from "@/components/ui/Card";
import { Icon } from "@/components/ui/Icon";
import { StatusPill } from "@/components/ui/StatusPill";
import { ToolsFont } from "./DealToolFrame";
import { codeAfter } from "./format";
import { matchesQuery, RULE_CATS, rulesQuery, type Cat, type RulesView } from "./rules-view";

type Rule = (typeof RULE_CATALOG)[number];

/** Rules that can produce a critical finding in the engine (src/lib/engine/rules: severity "critical"). */
export const CRITICAL_RULES = new Set(["01", "02", "06", "08", "14", "15"]);

/**
 * One line of a collapsed rule on phones: «Проверяем, что …» / «We check that …» eats the first words of every rule,
 * so the preview starts with what is checked. (Uzbek puts «tekshiramiz» at the end — nothing to drop.)
 */
export function rulePreview(text: string): string {
  const s = text.replace(/^(Проверяем, что|Проверяем|We check that|We check)\s+/i, "");
  return s === text ? text : s.charAt(0).toUpperCase() + s.slice(1);
}

const STATUSES: FindingStatus[] = ["ok", "discrepancy", "needs_review", "not_applicable"];
const UCP = ["14b", "14c", "29", "30"] as const;
/** Rules whose plain-language text points to a UCP 600 article (shown as a small meta line). */
const REFS = new Set(["05", "09", "15"]);

export function RulesCatalog({ initial }: { initial?: RulesView } = {}) {
  const { t, lang } = useI18n();
  const [q, setQ] = useState(initial?.q ?? "");
  const [cat, setCat] = useState<Cat | "all">(initial?.cat ?? "all");
  const [critOnly, setCritOnly] = useState(initial?.critOnly ?? false);
  /** Phones and desktop: one list 01–18 instead of categories — someone coming from «Правило 10» finds it in place. */
  const [byNum, setByNum] = useState(initial?.byNum ?? false);
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const query = q.trim().toLowerCase();

  // keep the view in the address: chips at once, the search after a short pause (no history entry per letter)
  useEffect(() => {
    const write = () => {
      const next = `${window.location.pathname}${rulesQuery({ q, cat, critOnly, byNum })}${window.location.hash}`;
      if (next !== `${window.location.pathname}${window.location.search}${window.location.hash}`) window.history.replaceState(window.history.state, "", next);
    };
    const id = window.setTimeout(write, 300);
    return () => window.clearTimeout(id);
  }, [q, cat, critOnly, byNum]);
  const toggle = (code: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(code)) n.delete(code);
      else n.add(code);
      return n;
    });
  /** «Что проверяем» in plain words (the engine catalog keeps the spec wording). */
  const check = (code: string) => t(`tools.rules.r.${code}`);
  /** Everything a rule card shows is searchable, including its UCP 600 reference line. */
  const haystack = (r: Rule) => [r.code, r.title[lang], check(r.code), r.example[lang], ...(REFS.has(r.code) ? [t(`tools.rules.ref.${r.code}`), "UCP 600"] : [])];
  const hit = (r: Rule) => !query || matchesQuery(haystack(r), query);
  const match = (r: Rule) => (!critOnly || CRITICAL_RULES.has(r.code)) && hit(r);
  // chip counts follow the search (and «Критичные»), so a chip never promises rules the list will not show
  const countIn = (codes: readonly string[]) => RULE_CATALOG.filter((r) => codes.includes(r.code) && match(r)).length;
  const allCount = RULE_CATALOG.filter(match).length;
  const critCount = RULE_CATALOG.filter((r) => CRITICAL_RULES.has(r.code) && hit(r) && (cat === "all" || RULE_CATS.find((c) => c.key === cat)?.codes.includes(r.code))).length;
  const byCode = useMemo(() => new Map(RULE_CATALOG.map((r) => [r.code as string, r])), []);
  const grouped = RULE_CATS.filter((c) => cat === "all" || c.key === cat).map((c) => ({
    key: c.key as string,
    title: t(`tools.rules.c.${c.key}`),
    rules: c.codes.map((code) => byCode.get(code)).filter((r): r is Rule => !!r && match(r)),
  }));
  const cats = byNum
    ? [{ key: "num", title: cat === "all" ? t("tools.rules.numTitle") : t(`tools.rules.c.${cat}`), rules: grouped.flatMap((c) => c.rules).sort((a, b) => a.code.localeCompare(b.code)) }]
    : grouped;
  const found = cats.reduce((n, c) => n + c.rules.length, 0);
  const filtered = !!query || cat !== "all" || critOnly;
  const reset = () => {
    setQ("");
    setCat("all");
    setCritOnly(false);
  };

  return (
    <div className="page tools-root pb-16">
      <ToolsFont />
      <header className="grid gap-2 pt-5 pb-4 md:pt-10 md:pb-6">
        <h1 className="h1 min-w-0 break-words max-sm:text-[1.75rem] max-sm:leading-[1.08]">{t("tools.rules.title")}</h1>
      </header>

      {/* search + filters */}
      <div className="no-print mb-6 grid gap-3 md:mb-8">
        <div className="grid max-w-[560px] gap-2">
          <label htmlFor="rules-q" className="sr-only">
            {t("tools.rules.search")}
          </label>
          <div className="input-wrap has-action relative">
            <Icon name="search" size={20} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-3" />
            <input
              id="rules-q"
              type="search"
              autoComplete="off"
              placeholder={t("tools.rules.searchPh")}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setQ("");
              }}
              className="input bg-white pl-12 [&::-webkit-search-cancel-button]:hidden"
            />
            {q ? (
              <button type="button" className="input-action" aria-label={t("tools.rules.clear")} onClick={() => setQ("")}>
                <Icon name="x" size={18} />
              </button>
            ) : null}
          </div>
        </div>
        {/* two groups that wrap as wholes: the sections, then «Критичные» + «По номеру» (no lonely divider) */}
        <div className="grid gap-2 md:flex md:flex-wrap md:items-center md:gap-x-4 md:gap-y-2">
          <div role="group" aria-label={t("tools.rules.toc")} className="no-scrollbar -mx-4 flex min-w-0 gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0 [&>button]:shrink-0">
            <button type="button" className="chip" aria-pressed={cat === "all"} onClick={() => setCat("all")}>
              {t("tools.rules.all")} <span className="count tabular-nums">{allCount}</span>
            </button>
            {RULE_CATS.map((c) => (
              <button key={c.key} type="button" className="chip" aria-pressed={cat === c.key} onClick={() => setCat(cat === c.key ? "all" : c.key)}>
                {t(`tools.rules.c.${c.key}`)} <span className="count tabular-nums">{countIn(c.codes)}</span>
              </button>
            ))}
          </div>
          {/* phones: the second row — the real filter first, its red dot doubles as the legend; sorting on the right */}
          <div className="flex items-center gap-2">
            <CritChip on={critOnly} count={critCount} onClick={() => setCritOnly((v) => !v)} />
            <SortChip on={byNum} onClick={() => setByNum((v) => !v)} className="max-md:ml-auto" />
          </div>
        </div>
        {filtered && found > 0 ? (
          <p className="m-0 flex min-h-10 flex-wrap items-center gap-x-3 text-sm font-semibold text-ink-3" aria-live="polite">
            <span>{t("tools.rules.found", { n: found })}</span>
            <ResetLink onClick={reset} />
          </p>
        ) : null}
      </div>

      <div className="grid gap-10 md:gap-12">
        {cats.map((c) =>
          c.rules.length ? (
            <section key={c.key} id={`cat-${c.key}`} aria-labelledby={`cat-${c.key}-h`} className="grid scroll-mt-[calc(var(--nav-h)+16px)] gap-3 md:gap-4">
              <div className="flex items-baseline gap-3">
                <h2 id={`cat-${c.key}-h`} className="h3">
                  {c.title}
                </h2>
                <span className="num text-base text-ink-3">{c.rules.length}</span>
              </div>

              {/* desktop: full cards */}
              <ul className="m-0 hidden list-none gap-3 p-0 md:grid md:grid-cols-2 xl:grid-cols-3">
                {c.rules.map((r) => (
                  <li key={r.code} className="contents">
                    <Card as="article" className="flex min-w-0 flex-col gap-3" aria-labelledby={`rule-${r.code}`}>
                      <div className="flex items-center gap-3">
                        <CodeBox code={r.code} />
                        <h3 id={`rule-${r.code}`} className="h4 m-0 min-w-0 flex-1">
                          <span className="sr-only">{t("tools.rules.rule", { code: r.code })} · </span>
                          {r.title[lang]}
                        </h3>
                        <Weight code={r.code} />
                      </div>
                      <div className="grid gap-1">
                        <p className="m-0 text-sm text-ink-2">{check(r.code)}</p>
                        {REFS.has(r.code) ? <p className="m-0 text-xs font-semibold text-ink-3">{t(`tools.rules.ref.${r.code}`)}</p> : null}
                      </div>
                      <div className="mt-auto grid gap-1 rounded-field bg-bg-2 p-3">
                        <span className="text-xs font-semibold uppercase tracking-wide text-ink-3">{t("tools.rules.example")}</span>
                        <p className="m-0 text-sm">{codeAfter(r.example[lang])}</p>
                      </div>
                    </Card>
                  </li>
                ))}
              </ul>

              {/* phones: compact list, a tap opens the rule */}
              <ul className="m-0 grid list-none overflow-hidden rounded-card-l border border-line bg-white p-0 shadow-card md:hidden">
                {c.rules.map((r) => {
                  const isOpen = open.has(r.code) || !!query;
                  return (
                    <li key={r.code} className="border-b border-line last:border-b-0">
                      <h3 className="m-0">
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          aria-controls={`rule-m-${r.code}`}
                          onClick={() => toggle(r.code)}
                          className="flex min-h-[64px] w-full items-start gap-3 px-4 py-3 text-left focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-blue"
                        >
                          <CodeBox code={r.code} small />
                          <span className="grid min-w-0 flex-1 gap-0.5">
                            <span className="flex min-w-0 items-center gap-2">
                              <span className="truncate font-display text-[0.98rem] font-bold tracking-[-0.01em]">
                                <span className="sr-only">{t("tools.rules.rule", { code: r.code })} · </span>
                                {r.title[lang]}
                              </span>
                              <Weight code={r.code} dotOnly />
                            </span>
                            <span className={cx("font-sans text-sm font-normal tracking-normal text-ink-3", !isOpen && "line-clamp-1")}>{isOpen ? check(r.code) : rulePreview(check(r.code))}</span>
                          </span>
                          <Icon name="chevron-down" size={20} className={cx("mt-2.5 shrink-0 text-ink-3 transition-transform duration-300", isOpen && "rotate-180")} />
                        </button>
                      </h3>
                      <div id={`rule-m-${r.code}`} hidden={!isOpen} className="grid gap-2 px-4 pb-4 pl-[68px]">
                        <Weight code={r.code} />
                        {REFS.has(r.code) ? <p className="m-0 text-xs font-semibold text-ink-3">{t(`tools.rules.ref.${r.code}`)}</p> : null}
                        <div className="grid gap-1 rounded-field bg-bg-2 p-3">
                          <span className="text-xs font-semibold uppercase tracking-wide text-ink-3">{t("tools.rules.example")}</span>
                          <p className="m-0 text-sm">{codeAfter(r.example[lang])}</p>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null,
        )}
        {found === 0 ? (
          // one message, with the way out inside it
          <div className="flex min-h-[72px] flex-wrap items-center gap-x-4 gap-y-1 rounded-card-l border-[1.5px] border-dashed border-ink/25 px-5 py-3 text-ink-3" role="status">
            <span className="inline-flex items-center gap-3">
              <Icon name="search" size={20} />
              {t("tools.rules.none")}
            </span>
            <ResetLink onClick={reset} />
          </div>
        ) : null}

        <p className="m-0 -mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink-3 md:-mt-6">
          <Weight code="01" />
          <span>{t("tools.rules.critHint")}</span>
        </p>

        <section id="statuses" aria-labelledby="statuses-h" className="grid scroll-mt-[calc(var(--nav-h)+16px)] gap-4">
          <h2 id="statuses-h" className="h3">
            {t("tools.rules.statusesTitle")}
          </h2>
          <Card className="grid gap-0" pad="s">
            <dl className="m-0 grid">
              {STATUSES.map((s) => (
                <div key={s} className="grid items-center gap-2 border-b border-line px-2 py-3 last:border-b-0 sm:grid-cols-[200px_minmax(0,1fr)]">
                  <dt>
                    <StatusPill status={s} size="l" />
                  </dt>
                  <dd className="m-0 text-ink-2">{t(`tools.rules.status.${s}`)}</dd>
                </div>
              ))}
            </dl>
          </Card>
          <p className="m-0 text-sm text-ink-3">{t("tools.rules.finalLine")}</p>
        </section>

        <section id="ucp" aria-labelledby="ucp-h" className="grid scroll-mt-[calc(var(--nav-h)+16px)] gap-4">
          <h2 id="ucp-h" className="h3">
            {t("tools.rules.ucpTitle")}
          </h2>
          <p className="m-0 max-w-[52em] text-ink-2">{t("tools.rules.ucpLead")}</p>
          {/* phones: one card, a row per article, text opens on tap */}
          <div className="overflow-hidden rounded-card-l border border-line bg-white shadow-card md:hidden">
            {UCP.map((u) => (
              <details key={u} className="group border-b border-line last:border-b-0">
                <summary className="flex min-h-[60px] cursor-pointer list-none items-center gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
                  <span className="badge badge-dark w-[4.6rem] shrink-0 justify-center">{t(`tools.rules.ucp.${u}.art`)}</span>
                  <span className="min-w-0 flex-1 font-semibold leading-snug">{t(`tools.rules.ucp.${u}.title`)}</span>
                  <Icon name="chevron-down" size={20} className="shrink-0 text-ink-3 transition-transform duration-300 group-open:rotate-180" />
                </summary>
                <p className="m-0 px-4 pb-4 text-sm text-ink-2">{t(`tools.rules.ucp.${u}.text`)}</p>
              </details>
            ))}
          </div>
          <ul className="m-0 hidden list-none gap-3 p-0 md:grid md:grid-cols-2">
            {UCP.map((u) => (
              <li key={u} className="contents">
                <Card className="grid content-start gap-2">
                  <span className="badge badge-dark w-fit">{t(`tools.rules.ucp.${u}.art`)}</span>
                  <h3 className="h4">{t(`tools.rules.ucp.${u}.title`)}</h3>
                  <p className="m-0 text-sm text-ink-2">{t(`tools.rules.ucp.${u}.text`)}</p>
                </Card>
              </li>
            ))}
          </ul>
          <Card tone="soft" className="grid gap-1">
            <span className="h4">{t("tools.rules.exampleTitle")}</span>
            <p className="m-0 text-sm text-ink-2">{t("tools.rules.exampleText")}</p>
          </Card>
        </section>

        <section aria-labelledby="limits-h" className="panel grid gap-4 bg-dark p-6 text-white md:p-10">
          <h2 id="limits-h" className="h3 text-white">
            {t("tools.rules.limitsTitle")}
          </h2>
          <ul className="m-0 grid gap-3 p-0">
            {["1", "2", "3", "4"].map((k) => (
              <li key={k} className="flex items-start gap-3">
                <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-lime text-ink" aria-hidden="true">
                  <Icon name="info" size={14} />
                </span>
                <span className="text-white/85">{t(`tools.rules.limit.${k}`)}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}

/** «Сбросить фильтры» as a text button with a 40px target. */
function ResetLink({ onClick }: { onClick: () => void }) {
  const { t } = useI18n();
  return (
    <button type="button" className="-mx-1 inline-flex min-h-10 items-center gap-1 rounded-full px-1 text-sm font-semibold text-ink-2 underline decoration-1 underline-offset-4 hover:text-ink" onClick={onClick}>
      {t("tools.rules.reset")}
    </button>
  );
}

/** «Критичные»: multi-select chip; off it shows the red dot used on every critical rule. */
function CritChip({ on, count, onClick }: { on: boolean; count: number; onClick: () => void }) {
  const { t } = useI18n();
  return (
    <button type="button" className="chip chip-multi shrink-0" aria-pressed={on} onClick={onClick}>
      {on ? <Icon name="check" size={16} /> : <span className="h-2 w-2 rounded-full bg-red" aria-hidden="true" />}
      {t("tools.rules.critOnly")} <span className="count tabular-nums">{count}</span>
    </button>
  );
}

/** «По номеру»: one list 01–18 instead of the categories. */
function SortChip({ on, onClick, className }: { on: boolean; onClick: () => void; className?: string }) {
  const { t } = useI18n();
  return (
    <button type="button" className={cx("chip chip-multi shrink-0", className)} aria-pressed={on} onClick={onClick}>
      {on ? <Icon name="check" size={16} /> : <span className="num text-[0.75rem] text-ink-3" aria-hidden="true">01</span>}
      {t("tools.rules.byNum")}
    </button>
  );
}

function CodeBox({ code, small }: { code: string; small?: boolean }) {
  return (
    <span className={cx("num grid shrink-0 place-items-center border-[1.5px] border-ink bg-lime", small ? "h-10 w-10 rounded-[12px] text-[0.95rem]" : "h-11 w-11 rounded-[14px] text-base")} aria-hidden="true">
      {code}
    </span>
  );
}

/** «Критично» (red dot) / «Важно» (amber dot); on phone rows only the dot, the word is read by screen readers. */
function Weight({ code, dotOnly }: { code: string; dotOnly?: boolean }) {
  const { t } = useI18n();
  const crit = CRITICAL_RULES.has(code);
  const label = t(crit ? "tools.rules.w.crit" : "tools.rules.w.major");
  if (dotOnly) {
    return (
      <span className={cx("h-2 w-2 shrink-0 rounded-full", crit ? "bg-red" : "bg-amber")} title={label}>
        <span className="sr-only">{label}</span>
      </span>
    );
  }
  return (
    <span className={cx("inline-flex w-fit shrink-0 items-center gap-1.5 rounded-pill px-2.5 py-1 text-xs font-semibold", crit ? "bg-red-soft text-red-ink" : "bg-amber-soft text-amber-ink")}>
      <span className={cx("h-2 w-2 rounded-full", crit ? "bg-red" : "bg-amber")} aria-hidden="true" />
      {label}
    </span>
  );
}
