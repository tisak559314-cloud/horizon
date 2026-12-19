"use client";
/**
 * CFO calculator: cost of a payment delay under an LC (spec p.10–12).
 * All math comes from the engine (computeDelayScenario / interestTable / delaySavings, decimal.js, cents rounding).
 * Empty by default — only the expected receipt may be prefilled (e.g. the LC amount on /deals/[id]/costs).
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { bridgePeriods, computeDelayScenario, delaySavings, interestTable, PDF_EXAMPLE_SCENARIO, simpleInterest, type DelayScenarioOutcome } from "@/lib/engine";
import { useI18n } from "@/lib/i18n";
import type { DelayScenarioInput, Lang } from "@/lib/types";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Chip, ChipGroup } from "@/components/ui/Chip";
import { Field, Input } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { cx } from "@/components/ui/utils";
import { fieldErrors, isNoDelay, keepDays, keepMoney, loanPending, MAX_DELAY_DAYS, MAX_RATE_PCT, missingEssentials, toScenarioInput, type FormState } from "./calc";
import { chartDays, codeAfter, DELAY_CHIPS, money, num, parseInt0 } from "./format";

export interface DelayCalculatorProps {
  /** Prefill the expected receipt (e.g. LC amount). Nothing else is prefilled. */
  initialReceipt?: number | null;
  /** Currency of the deal (LC currency). Default USD. */
  currency?: string | null;
  /** Heading level id prefix (several calculators on one page are not expected). */
  className?: string;
  /** Extra offset (px) under the top bar for the sticky total — e.g. the deal tabs row above it. */
  stickyOffset?: number;
  /** Called with the total extra cost (null while the essentials are missing) — e.g. the costs summary. */
  onTotal?: (total: { amount: number; currency: string; days: number } | null) => void;
}

const BASE_CURRENCIES = ["USD", "EUR", "UZS"];
const SAVING_CHIPS = [0, 5, 10, 15, 20];

function emptyForm(currency: string, receipt: number | null | undefined, lang: Lang): FormState {
  return {
    currency,
    openingBalance: "",
    expectedReceipt: receipt != null && receipt > 0 ? num(receipt, lang) : "",
    delayDays: "",
    loanToRepay: "",
    loanRatePct: "",
    loanExtensionAllowed: null,
    payments: [],
    bridgeRatePct: "",
    basis: 365,
    extraCosts: [],
  };
}

export function DelayCalculator({ initialReceipt, currency, className, stickyOffset = 0, onTotal }: DelayCalculatorProps) {
  const { t, lang } = useI18n();
  const cur = (currency || "USD").toUpperCase();
  const seq = useRef(1);
  const nextId = () => seq.current++;
  const [f, setF] = useState<FormState>(() => emptyForm(cur, initialReceipt, lang));
  const [savingTo, setSavingTo] = useState("");

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setF((s) => ({ ...s, [k]: v }));

  const fillExample = () => {
    const ex = PDF_EXAMPLE_SCENARIO;
    const exLabels = [t("tools.calc.ex.salaries"), t("tools.calc.ex.rent")];
    setF({
      currency: ex.currency,
      openingBalance: num(ex.openingBalance, lang),
      expectedReceipt: num(ex.expectedReceipt, lang),
      delayDays: String(ex.delayDays),
      loanToRepay: num(ex.loanToRepay, lang),
      loanRatePct: String(ex.loanRatePct),
      loanExtensionAllowed: ex.loanExtensionAllowed,
      payments: ex.payments.map((p, i) => ({ id: nextId(), label: exLabels[i] ?? p.label, day: String(p.day), amount: num(p.amount, lang) })),
      bridgeRatePct: String(ex.bridgeRatePct),
      basis: ex.basis,
      extraCosts: ex.extraCosts.map((c, i) => ({ id: nextId(), label: i === 0 ? t("tools.calc.ex.reissue") : c.label, amount: num(c.amount, lang) })),
    });
    setSavingTo("10");
  };

  /** Back to the start: empty, except the receipt the page prefilled (the LC amount on /costs). */
  const clear = () => {
    setF(emptyForm(cur, initialReceipt, lang));
    setSavingTo("");
  };

  const start = emptyForm(cur, initialReceipt, lang);
  const touched =
    f.currency !== start.currency ||
    f.expectedReceipt !== start.expectedReceipt ||
    !!(f.openingBalance || f.delayDays || f.loanToRepay || f.loanRatePct || f.bridgeRatePct) ||
    f.loanExtensionAllowed !== null ||
    f.payments.length > 0 ||
    f.extraCosts.length > 0;
  const pending = loanPending(f);
  const askExtension = () => {
    const el = document.getElementById("calc-ext");
    if (!el) return;
    el.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
    el.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
  };

  const input = useMemo(
    () =>
      toScenarioInput(
        f,
        (i) => t("tools.calc.paymentN", { n: i + 1 }),
        (i) => t("tools.calc.costN", { n: i + 1 }),
      ),
    [f, t],
  );
  const result = useMemo(() => (input ? computeDelayScenario(input, lang) : null), [input, lang]);
  const errs = useMemo(() => fieldErrors(f), [f]);
  const noDelay = isNoDelay(f);
  const totalAmount = result ? result.totalExtraCost : noDelay ? 0 : null;
  const totalDays = input?.delayDays ?? 0;
  useEffect(() => {
    onTotal?.(totalAmount !== null ? { amount: totalAmount, currency: f.currency, days: totalDays } : null);
  }, [onTotal, totalAmount, totalDays, f.currency]);
  /** Error text under a field (sets aria-invalid through Field). */
  const er = (k: string) => (errs[k] ? t(`tools.calc.err.${errs[k]}`, { max: MAX_DELAY_DAYS, rate: MAX_RATE_PCT }) : undefined);
  /** Field name of an error key, for «Исправьте: …» in the result panel and the phone bar. */
  const errLabel = (k: string) => {
    const row = /^(pay|cost)\.(\d+)\./.exec(k);
    if (row) {
      const list: Array<{ id: number }> = row[1] === "pay" ? f.payments : f.extraCosts;
      const n = list.findIndex((x) => String(x.id) === row[2]) + 1;
      return t(row[1] === "pay" ? "tools.calc.paymentN" : "tools.calc.costN", { n });
    }
    return t(LABEL_KEY[k] ?? "tools.calc.total");
  };
  const errorKeys = Object.keys(errs);
  /** Bad values block the total (no partial sums); the first one is named in the panel and in the phone bar. */
  const fix = [...new Set(errorKeys.map(errLabel))].map((label, i) => ({ id: i === 0 ? fieldId(errorKeys[0]) : "", label }));
  /** What the first answer still needs (phones: shown in the dark bar, a tap focuses the field). */
  const missing: Array<{ id: string; label: string }> = missingEssentials(f).map((k) =>
    k === "receipt" ? { id: "calc-receipt", label: t("tools.calc.missReceipt") } : { id: "calc-delay", label: t("tools.calc.missDelay") },
  );
  const blockedByError = !noDelay && errorKeys.length > 0;

  const currencies = BASE_CURRENCIES.includes(cur) ? BASE_CURRENCIES : [cur, ...BASE_CURRENCIES];
  const delayNum = parseInt0(f.delayDays);
  /** Payment / cost rows: the inputs sit outside <Field>, so they get aria-invalid and their own error line. */
  const rowErr = (key: string) => (errs[key] ? { "aria-invalid": true as const, "aria-describedby": `${fieldId(key)}-err` } : {});
  const m = (n: number | null | undefined, sign = false) => money(n, f.currency, lang, { sign });

  return (
    <div className={cx("grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]", className)}>
      {/* ───────────── inputs ───────────── */}
      {/* the card is the container: field pairs sit side by side only when the card itself is wide enough */}
      <Card className="@container grid min-w-0 gap-6" aria-labelledby="calc-inputs-h">
        {/* one action next to the title: the example while the form is as it opened, «Очистить» once something is typed */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-3">
          <h2 id="calc-inputs-h" className="h3 mr-auto">
            {t("tools.calc.inputs")}
          </h2>
          {touched ? (
            <Button size="s" variant="white" icon="x" onClick={clear}>
              {t("tools.calc.clear")}
            </Button>
          ) : (
            <Button size="s" variant="white" icon="sparkle" onClick={fillExample}>
              {t("tools.calc.example")}
            </Button>
          )}
        </div>

        <Group title={t("tools.calc.g.money")}>
          <ChipGroup label={t("tools.calc.currency")}>
            {currencies.map((c) => (
              <Chip key={c} selected={f.currency === c} onClick={() => set("currency", c)}>
                {c}
              </Chip>
            ))}
          </ChipGroup>
          <div className="grid gap-4 @[30rem]:grid-cols-2">
            <Field id="calc-receipt" label={t("tools.calc.receipt")} hint={t("tools.calc.receiptHint")} error={er("receipt")}>
              <Input inputMode="decimal" autoComplete="off" placeholder={t("tools.calc.ph.receipt")} suffix={f.currency} value={f.expectedReceipt} onChange={(e) => set("expectedReceipt", keepMoney(e.target.value))} />
            </Field>
            <Field id="calc-opening" label={t("tools.calc.opening")} hint={t("tools.calc.openingHint")} error={er("opening")}>
              <Input inputMode="decimal" autoComplete="off" placeholder={t("tools.calc.ph.opening")} suffix={f.currency} value={f.openingBalance} onChange={(e) => set("openingBalance", keepMoney(e.target.value))} />
            </Field>
          </div>
          <Field id="calc-delay" label={t("tools.calc.delay")} hint={t("tools.calc.delayHint")} error={er("delay")}>
            <Input inputMode="numeric" autoComplete="off" maxLength={4} placeholder={t("tools.calc.ph.delay")} suffix={t("tools.unit.days")} value={f.delayDays} onChange={(e) => set("delayDays", keepDays(e.target.value))} />
          </Field>
          {/* narrow card: two even rows of three — never one chip alone on a second line */}
          <ChipGroup label={t("tools.calc.delayChips")} className="grid grid-cols-3 @[30rem]:flex">
            {DELAY_CHIPS.map((d) => (
              <Chip key={d} selected={delayNum === d} onClick={() => set("delayDays", String(d))}>
                {t("common.days", { n: d })}
              </Chip>
            ))}
          </ChipGroup>
        </Group>

        <Group title={t("tools.calc.g.loan")}>
          <div className="grid gap-4 @[30rem]:grid-cols-2">
            <Field id="calc-loan" label={t("tools.calc.loan")} hint={t("tools.calc.loanHint")} error={er("loan")}>
              <Input inputMode="decimal" autoComplete="off" placeholder={t("tools.calc.ph.loan")} suffix={f.currency} value={f.loanToRepay} onChange={(e) => set("loanToRepay", keepMoney(e.target.value))} />
            </Field>
            <Field id="calc-rate" label={t("tools.calc.rate")} hint={t("tools.calc.rateHint")} error={er("rate")}>
              <Input inputMode="decimal" autoComplete="off" placeholder={t("tools.calc.ph.rate")} suffix="%" value={f.loanRatePct} onChange={(e) => set("loanRatePct", keepMoney(e.target.value))} />
            </Field>
          </div>
          <div id="calc-ext" className="grid gap-2">
            <p className="m-0 text-[0.92rem] font-[650]">{t("tools.calc.extQ")}</p>
            <ChipGroup label={t("tools.calc.extQ")}>
              <Chip selected={f.loanExtensionAllowed === true} onClick={() => set("loanExtensionAllowed", f.loanExtensionAllowed === true ? null : true)}>
                {t("tools.calc.extYes")}
              </Chip>
              <Chip selected={f.loanExtensionAllowed === false} onClick={() => set("loanExtensionAllowed", f.loanExtensionAllowed === false ? null : false)}>
                {t("tools.calc.extNo")}
              </Chip>
            </ChipGroup>
          </div>
        </Group>

        <Group title={t("tools.calc.g.payments")} hint={t("tools.calc.paymentsHint")}>
          {f.payments.map((p, i) => (
            <div key={p.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 rounded-card border border-line p-2.5">
              <Input
                aria-label={t("tools.calc.paymentLabel", { n: i + 1 })}
                placeholder={t("tools.calc.ph.paymentLabel")}
                value={p.label}
                onChange={(e) => set("payments", f.payments.map((x) => (x.id === p.id ? { ...x, label: e.target.value } : x)))}
              />
              <div className="self-center">
                <Button
                  variant="ghost"
                  iconOnly
                  icon="trash"
                  aria-label={t("tools.calc.removeRow", { n: i + 1 })}
                  onClick={() => set("payments", f.payments.filter((x) => x.id !== p.id))}
                />
              </div>
              <div className="col-span-2 grid grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] gap-2">
                <Input
                  id={fieldId(`pay.${p.id}.day`)}
                  inputMode="numeric"
                  maxLength={4}
                  aria-label={t("tools.calc.paymentDay", { n: i + 1 })}
                  {...rowErr(`pay.${p.id}.day`)}
                  placeholder={t("tools.calc.ph.day")}
                  suffix={t("tools.unit.day")}
                  value={p.day}
                  onChange={(e) => set("payments", f.payments.map((x) => (x.id === p.id ? { ...x, day: keepDays(e.target.value) } : x)))}
                />
                <Input
                  id={fieldId(`pay.${p.id}.amount`)}
                  inputMode="decimal"
                  aria-label={t("tools.calc.paymentAmount", { n: i + 1 })}
                  {...rowErr(`pay.${p.id}.amount`)}
                  placeholder="0"
                  suffix={f.currency}
                  value={p.amount}
                  onChange={(e) => set("payments", f.payments.map((x) => (x.id === p.id ? { ...x, amount: keepMoney(e.target.value) } : x)))}
                />
              </div>
              <RowErrors
                items={[
                  { key: `pay.${p.id}.day`, label: t("tools.calc.paymentDay", { n: i + 1 }), text: er(`pay.${p.id}.day`) },
                  { key: `pay.${p.id}.amount`, label: t("tools.calc.paymentAmount", { n: i + 1 }), text: er(`pay.${p.id}.amount`) },
                ]}
              />
            </div>
          ))}
          <div>
            <Button size="s" variant="white" icon="plus" onClick={() => set("payments", [...f.payments, { id: nextId(), label: "", day: "", amount: "" }])}>
              {t("tools.calc.addPayment")}
            </Button>
          </div>
        </Group>

        <Group title={t("tools.calc.g.bridge")}>
          <Field id="calc-bridgeRate" label={t("tools.calc.bridgeRate")} hint={t("tools.calc.bridgeRateHint")} error={er("bridgeRate")}>
            <Input inputMode="decimal" autoComplete="off" placeholder={t("tools.calc.ph.bridgeRate")} suffix="%" value={f.bridgeRatePct} onChange={(e) => set("bridgeRatePct", keepMoney(e.target.value))} />
          </Field>
          <div className="grid gap-2">
            <span className="field-label">
              <span>{t("tools.calc.basis")}</span>
              <span className="field-hint">{t("tools.calc.basisHint")}</span>
            </span>
            <ChipGroup label={t("tools.calc.basis")}>
              {([365, 360] as const).map((b) => (
                <Chip key={b} selected={f.basis === b} onClick={() => set("basis", b)}>
                  {t("tools.calc.basisN", { n: b })}
                </Chip>
              ))}
            </ChipGroup>
          </div>
        </Group>

        <Group title={t("tools.calc.g.extra")} hint={t("tools.calc.extraHint")}>
          {f.extraCosts.map((c, i) => (
            <div key={c.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 rounded-card border border-line p-2.5">
              <Input
                aria-label={t("tools.calc.costLabel", { n: i + 1 })}
                placeholder={t("tools.calc.ph.costLabel")}
                value={c.label}
                onChange={(e) => set("extraCosts", f.extraCosts.map((x) => (x.id === c.id ? { ...x, label: e.target.value } : x)))}
              />
              <div className="self-center">
                <Button variant="ghost" iconOnly icon="trash" aria-label={t("tools.calc.removeRow", { n: i + 1 })} onClick={() => set("extraCosts", f.extraCosts.filter((x) => x.id !== c.id))} />
              </div>
              <div className="col-span-2 grid @[30rem]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                <Input
                  id={fieldId(`cost.${c.id}.amount`)}
                  inputMode="decimal"
                  aria-label={t("tools.calc.costAmount", { n: i + 1 })}
                  {...rowErr(`cost.${c.id}.amount`)}
                  placeholder="0"
                  suffix={f.currency}
                  value={c.amount}
                  onChange={(e) => set("extraCosts", f.extraCosts.map((x) => (x.id === c.id ? { ...x, amount: keepMoney(e.target.value) } : x)))}
                />
              </div>
              <RowErrors items={[{ key: `cost.${c.id}.amount`, label: t("tools.calc.costAmount", { n: i + 1 }), text: er(`cost.${c.id}.amount`) }]} />
            </div>
          ))}
          <div>
            <Button size="s" variant="white" icon="plus" onClick={() => set("extraCosts", [...f.extraCosts, { id: nextId(), label: "", amount: "" }])}>
              {t("tools.calc.addCost")}
            </Button>
          </div>
        </Group>
      </Card>

      {/* ───────────── results ───────────── */}
      <section className="grid min-w-0 content-start gap-4 lg:self-stretch" aria-labelledby="calc-res-h" style={{ ["--calc-top" as string]: `calc(var(--nav-h) + ${12 + stickyOffset}px)` }}>
        <h2 id="calc-res-h" className="sr-only">
          {t("tools.calc.results")}
        </h2>
        {input && result ? (
          <DelayResults input={input} r={result} m={m} lang={lang} savingTo={savingTo} setSavingTo={setSavingTo} loanPending={pending} onAnswer={askExtension} />
        ) : noDelay ? (
          <div className="lg:sticky lg:top-[var(--calc-top)]">
            <NoDelayResult amount={m(0)} />
          </div>
        ) : (
          <div className="lg:sticky lg:top-[var(--calc-top)]">
            <EmptyResults fix={blockedByError ? fix.map((x) => x.label) : null} />
          </div>
        )}
      </section>
      <PhoneTotal
        amount={totalAmount !== null ? m(totalAmount) : null}
        days={totalDays}
        missing={blockedByError ? [] : missing}
        fix={blockedByError ? fix : []}
        state={result ? "result" : noDelay ? "none" : blockedByError ? "fix" : "empty"}
      />
    </div>
  );
}

/** Field name per error key (row keys are named by their row number, see errLabel). */
const LABEL_KEY: Record<string, string> = {
  receipt: "tools.calc.receipt",
  opening: "tools.calc.opening",
  delay: "tools.calc.delay",
  loan: "tools.calc.loan",
  rate: "tools.calc.rate",
  bridgeRate: "tools.calc.bridgeRate",
};

/** Element id of a form field by its error key: "pay.3.day" → "calc-pay-3-day". */
const fieldId = (key: string) => `calc-${key.replace(/\./g, "-")}`;

/** Error lines under a payment / cost row (its inputs sit outside <Field>). */
function RowErrors({ items }: { items: Array<{ key: string; label: string; text: string | undefined }> }) {
  const shown = items.filter((x) => x.text);
  if (!shown.length) return null;
  return (
    <div className="col-span-2 grid gap-0.5">
      {shown.map((x) => (
        <span key={x.key} id={`${fieldId(x.key)}-err`} className="field-error" role="alert">
          {x.label}: {x.text}
        </span>
      ))}
    </div>
  );
}

type BarState = "result" | "none" | "fix" | "empty";

/**
 * Phones: the result sits under the whole form, so a dark line holds above the bottom navigation (skill §12) — or
 * 12px above the screen edge when there is no navigation (logged out): the offset comes from --bottom-bar-h.
 * With a result it shows the total and scrolls to the breakdown; before that it says what the first answer still
 * needs (or which field to fix) and a tap focuses that field. It hides while the result panel — empty or filled — is
 * on screen or above it, so at the end of the page it never covers the footer.
 */
function PhoneTotal({
  amount,
  days,
  missing,
  fix,
  state,
}: {
  amount: string | null;
  days: number;
  missing: Array<{ id: string; label: string }>;
  fix: Array<{ id: string; label: string }>;
  state: BarState;
}) {
  const { t } = useI18n();
  const [totalSeen, setTotalSeen] = useState(false);
  const [inView, setInView] = useState(true);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const ready = amount !== null;
  // shown only while the calculator itself is on screen (on /costs the fees come first)
  useEffect(() => {
    const root = rootRef.current?.parentElement;
    if (!root || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setInView(e.isIntersecting));
    io.observe(root);
    return () => io.disconnect();
  }, []);
  // the panel element changes with the state (empty / fix / no delay / result) — observe the one on screen
  useEffect(() => {
    const el = document.getElementById("calc-total");
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setTotalSeen(e.isIntersecting || e.boundingClientRect.top < 0), { threshold: 0.15 });
    io.observe(el);
    return () => io.disconnect();
  }, [state]);
  const hidden = totalSeen || !inView;
  const smooth = () => (window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth") as ScrollBehavior;
  const target = fix[0] ?? missing[0] ?? null;
  const onClick = () => {
    if (ready) {
      document.getElementById("calc-total")?.scrollIntoView({ behavior: smooth(), block: "start" });
      return;
    }
    const el = target?.id ? (document.getElementById(target.id) as HTMLInputElement | null) : null;
    if (!el) return;
    el.scrollIntoView({ behavior: smooth(), block: "center" });
    el.focus({ preventScroll: true });
  };
  const need = fix.length
    ? t("tools.calc.barFix", { what: fix.map((x) => x.label).join(", ") })
    : t("tools.calc.barNeed", { what: missing.map((x) => x.label).join(t("tools.calc.barAnd")) });
  return (
    <>
      {/* room for the bar (56px) and its 12px offset; the bottom navigation has its own room (body padding) */}
      <div ref={rootRef} aria-hidden="true" className="h-[68px] lg:hidden" />
      <button
        type="button"
        aria-hidden={hidden || undefined}
        tabIndex={hidden ? -1 : 0}
        onClick={onClick}
        className={cx(
          "fixed inset-x-2.5 z-[60] flex min-h-14 items-center justify-between gap-3 rounded-[20px] border-[1.5px] border-ink bg-dark px-5 py-2 text-left text-white shadow-[0_10px_30px_-8px_rgba(10,11,16,0.35)] transition-[opacity,transform] duration-300 lg:hidden",
          "bottom-[calc(var(--bottom-bar-h)+12px+env(safe-area-inset-bottom))]",
          hidden ? "pointer-events-none translate-y-3 opacity-0" : "opacity-100",
        )}
      >
        <span className="grid min-w-0">
          <span className="text-xs font-semibold text-white/65">{ready && days > 0 ? t("tools.calc.barTotal", { n: days }) : t("tools.calc.total")}</span>
          {ready ? (
            <span className="num truncate text-xl text-lime">{amount}</span>
          ) : (
            <span className={cx("truncate text-sm font-semibold", fix.length ? "text-red" : "text-white")}>{need}</span>
          )}
        </span>
        <span className="inline-flex shrink-0 items-center gap-1.5 text-sm font-semibold">
          {ready ? t("tools.calc.toBreakdown") : fix.length ? t("tools.calc.barFixGo") : t("tools.calc.barFill")}
          <Icon name={ready ? "chevron-down" : "arrow-right"} size={18} />
        </span>
      </button>
    </>
  );
}

/**
 * Before the first numbers: the dark total panel with dashed slots for what will appear — no invented values.
 * `fix`: fields that hold a value we cannot use — the panel names them instead of asking for input again.
 */
function EmptyResults({ fix = null }: { fix?: string[] | null }) {
  const { t } = useI18n();
  const rows = [t("tools.calc.lineLoan"), t("tools.calc.g.bridge"), t("tools.calc.balanceAfter")];
  return (
    <div id="calc-total" className="panel grid scroll-mt-[calc(var(--nav-h)+16px)] gap-5 bg-dark p-6 text-white md:p-8">
      <div className="grid gap-1.5" role={fix ? "status" : undefined}>
        <p className="m-0 flex items-center gap-2 font-semibold">
          <Icon name={fix ? "alert" : "calculator"} size={20} className={fix ? "text-red" : "text-lime"} />
          {fix ? t("tools.calc.fixTitle", { what: fix.join(", ") }) : t("tools.calc.emptyTitle")}
        </p>
        <p className="m-0 text-sm text-white/65">{fix ? t("tools.calc.fixText") : t("tools.calc.emptyText")}</p>
      </div>
      <div className="grid gap-2">
        <p className="m-0 text-sm font-semibold text-white/70">{t("tools.calc.total")}</p>
        <span className="block h-[clamp(2.6rem,5vw,3.4rem)] w-[min(100%,300px)] rounded-[14px] border-[1.5px] border-dashed border-lime/60" aria-hidden="true" />
      </div>
      <ul className="m-0 grid list-none gap-0 border-t border-white/15 p-0">
        {rows.map((r) => (
          <li key={r} className="flex items-center justify-between gap-4 border-b border-white/15 py-3 text-sm text-white/80 last:border-b-0">
            <span>{r}</span>
            <span className="h-6 w-24 shrink-0 rounded-pill border-[1.5px] border-dashed border-white/30" aria-hidden="true" />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Delay 0 days: the payment is on time, so there is nothing extra to pay — said plainly, not as an empty form. */
function NoDelayResult({ amount }: { amount: string }) {
  const { t } = useI18n();
  return (
    <div id="calc-total" className="panel grid scroll-mt-[calc(var(--nav-h)+16px)] gap-2 bg-dark p-6 text-white md:p-8" role="status">
      <p className="m-0 text-sm font-semibold text-white/70">{t("tools.calc.total")}</p>
      <p className="num m-0 text-[clamp(2.2rem,5vw,3.4rem)] text-lime">{amount}</p>
      <p className="m-0 mt-1 font-semibold">{t("tools.calc.noDelay")}</p>
    </div>
  );
}

function Group({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <fieldset className="m-0 grid gap-3 border-0 p-0">
      <legend className="mb-3 p-0">
        <span className="h4 block">{title}</span>
        {hint ? <span className="mt-1 block text-sm text-ink-3">{hint}</span> : null}
      </legend>
      {children}
    </fieldset>
  );
}

export function DelayResults({
  input,
  r,
  m,
  lang,
  savingTo,
  setSavingTo,
  loanPending = false,
  onAnswer,
}: {
  input: DelayScenarioInput;
  r: DelayScenarioOutcome;
  m: (n: number | null | undefined, sign?: boolean) => string;
  lang: Lang;
  savingTo: string;
  setSavingTo: (v: string) => void;
  /** A loan is typed but «продлит ли банк» is not answered — it is left out of the numbers below. */
  loanPending?: boolean;
  onAnswer?: () => void;
}) {
  const { t } = useI18n();
  const delay = input.delayDays;
  const noLoan = input.loanToRepay <= 0;

  // Drop the "loan repayment" row when there is no loan; the bridge row is explained below (with its formula).
  const onTimeRows = r.onTime.rows.filter((_, i) => !(noLoan && i === 2));
  const delayedRowsAll = r.bridgeLoan ? r.delayed.rows.slice(0, -1) : r.delayed.rows;
  const delayedRows = delayedRowsAll.filter((_, i) => !(noLoan && i === 2));

  // steps: [loan?] [bridge tranche…] [sum?] [balance]
  const loanSteps = r.loanExtraInterest > 0 ? 1 : 0;
  const parts = [r.loanExtraInterest, r.bridgeLoan?.interest ?? 0, r.extraCostsTotal].filter((x) => x > 0).length;
  const tail = (parts ? 1 : 0) + 1;
  const steps = r.steps.map((x) => codeAfter(tidyFormula(x)));
  const loanStep = loanSteps ? steps[0] : null;
  const bridgeSteps = mergeBridgeSteps(steps.slice(loanSteps, Math.max(loanSteps, steps.length - tail)), input, r, m);
  // «A + B = C» only says something with two or more parts («2 400 EUR = 2 400 EUR» is noise)
  const sumStep = parts >= 2 ? steps[steps.length - 2] : null;
  const balanceStep = steps[steps.length - 1] ?? null;
  const short = r.balanceAfterCosts < 0;

  // The chart and the savings card are about the old loan's interest — only when that loan is extended and runs on.
  const showChart = input.loanExtensionAllowed && input.loanToRepay > 0 && input.loanRatePct > 0;

  // Bridge wording follows the parts: «330 000 USD на 30 дн. + 60 000 USD на 25 дн.», one part keeps the short text.
  const periods = r.bridgeLoan ? bridgePeriods(r.bridgeTranches) : [];
  const bridgeParts = periods.map((p) => t("tools.calc.bridgePart", { amount: m(p.amount), days: p.days })).join(" + ");

  return (
    <>
      {/* from 1024 px the total stays in view while the lower fields are filled; the cards below scroll under it */}
      {/* only the rounded panel itself sticks — no painted box around it */}
      <div className="lg:sticky lg:top-[var(--calc-top)] lg:z-10 lg:rounded-[var(--radius-xl)]">
      <div id="calc-total" className="panel @container scroll-mt-[calc(var(--nav-h)+16px)] bg-dark p-6 text-white md:p-8">
        <p className="m-0 text-sm font-semibold text-white/70">{t("tools.calc.total")}</p>
        <p className="num m-0 mt-2 min-w-0 text-[clamp(1.6rem,11cqi,3.4rem)] text-lime [overflow-wrap:anywhere]">{m(r.totalExtraCost)}</p>
        {sumStep ? <p className="m-0 mt-2 text-sm text-white/70 tabular-nums [overflow-wrap:anywhere]">{sumStep}</p> : null}
        <hr className="my-5 border-0 border-t border-white/15" />
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <span className="font-semibold">{short ? t("tools.calc.shortAfter") : t("tools.calc.balanceAfter")}</span>
          <span className={cx("num min-w-0 text-2xl [overflow-wrap:anywhere]", short && "text-red")}>{m(short ? -r.balanceAfterCosts : r.balanceAfterCosts)}</span>
        </div>
        {balanceStep ? <p className="m-0 mt-2 text-sm text-white/70 tabular-nums [overflow-wrap:anywhere]">{balanceStep}</p> : null}
        <p className="m-0 mt-4 text-xs text-white/60">{t("tools.calc.assumptions", { basis: input.basis })}</p>
      </div>
      </div>
      {loanPending ? (
        <div className="notice notice-warn flex-wrap items-center justify-between" role="status">
          <span className="flex items-start gap-2">
            <Icon name="info" size={18} />
            <span>{t("tools.calc.extPending")}</span>
          </span>
          {onAnswer ? (
            <Button size="s" variant="white" onClick={onAnswer}>
              {t("tools.calc.extAnswer")}
            </Button>
          ) : null}
        </div>
      ) : null}

      {/* cash flow: on time vs delayed */}
      <Card className="@container grid gap-4">
        <h3 className="h4">{t("tools.calc.flow")}</h3>
        <div className="grid gap-4 @[40rem]:grid-cols-2">
          <FlowColumn title={t("tools.calc.onTime")} rows={onTimeRows} m={m} end={{ label: t("tools.calc.onTimeEnd"), amount: r.onTime.endBalance }} />
          <FlowColumn
            title={t("tools.calc.delayed", { n: delay })}
            rows={delayedRows}
            m={m}
            end={
              r.delayed.endBalance < 0
                ? { label: t("tools.calc.deficit"), amount: r.delayed.shortfall, bad: true }
                : { label: t("tools.calc.beforeLoan"), amount: r.delayed.endBalance }
            }
          />
        </div>
        {r.bridgeLoan ? (
          <p className="m-0 text-sm text-ink-2">
            {periods.length > 1
              ? t("tools.calc.bridgeExplainParts", { parts: bridgeParts, n: delay, end: m(r.onTime.endBalance) })
              : t("tools.calc.bridgeExplain", { amount: m(r.bridgeLoan.amount), days: r.bridgeLoan.days, n: delay, end: m(r.onTime.endBalance) })}
          </p>
        ) : (
          <p className="m-0 text-sm text-ink-2">{t("tools.calc.sameEnd", { n: delay, end: m(r.onTime.endBalance) })}</p>
        )}
        {!input.loanExtensionAllowed && r.dayZeroShortfallIfNoExtension !== null && r.dayZeroShortfallIfNoExtension > 0 ? (
          <div className="notice notice-bad" role="alert">
            <Icon name="alert" size={18} />
            <span>{t("tools.calc.noExtension", { amount: m(r.dayZeroShortfallIfNoExtension) })}</span>
          </div>
        ) : null}
        {r.bridgeLoan && input.bridgeRatePct <= 0 ? (
          <div className="notice notice-warn">
            <Icon name="info" size={18} />
            <span>{t("tools.calc.noBridgeRate")}</span>
          </div>
        ) : null}
      </Card>

      {/* extra costs, explained in rows */}
      <Card className="grid gap-3">
        <h3 className="h4">{t("tools.calc.extraTitle")}</h3>
        <ul className="m-0 grid list-none gap-0 p-0">
          {input.loanToRepay > 0 ? (
            <CostLine
              label={input.loanExtensionAllowed ? t("tools.calc.lineLoan") : t("tools.calc.lineLoanNoExt")}
              formula={loanStep ?? (input.loanExtensionAllowed && input.loanRatePct <= 0 ? t("tools.calc.noRate") : null)}
              amount={m(r.loanExtraInterest)}
            />
          ) : null}
          {r.bridgeLoan ? (
            <CostLine
              label={periods.length > 1 ? t("tools.calc.lineBridgeParts", { parts: bridgeParts }) : t("tools.calc.lineBridge", { amount: m(r.bridgeLoan.amount), days: r.bridgeLoan.days })}
              formula={bridgeSteps.join("\n") || null}
              amount={m(r.bridgeLoan.interest)}
            />
          ) : null}
          {input.extraCosts.map((c, i) => (
            <CostLine key={i} label={c.label} formula={null} amount={m(c.amount)} />
          ))}
          {input.loanToRepay <= 0 && !r.bridgeLoan && input.extraCosts.length === 0 ? (
            <li className="py-2 text-sm text-ink-3">{t("tools.calc.noExtra")}</li>
          ) : null}
        </ul>
      </Card>

      {showChart ? <InterestBars input={input} m={m} lang={lang} /> : null}
      {showChart && delay > 0 ? <Savings input={input} m={m} savingTo={savingTo} setSavingTo={setSavingTo} /> : null}
    </>
  );
}

/** "$350 000,00" → "$350 000" (the spec writes whole amounts without cents). */
export function tidyFormula(s: string): string {
  return s.replace(/(\d)[,.]00(?!\d)/g, "$1");
}

/**
 * The engine bridges each payment separately (two payments on day 5 → two tranches). When all tranches run the same
 * number of days and the combined formula gives the same cents, show one line like the spec: "$40 000 × 18% × 25 / 365".
 */
function mergeBridgeSteps(
  lines: string[],
  input: DelayScenarioInput,
  r: DelayScenarioOutcome,
  m: (n: number | null | undefined) => string,
): string[] {
  if (lines.length < 2 || !r.bridgeLoan) return lines;
  const days = lines.map((l) => / × (\d+) \/ \d+ = /.exec(l)?.[1] ?? null);
  if (days.some((d) => d === null) || new Set(days).size !== 1) return lines;
  const d = Number(days[0]);
  const combined = simpleInterest(r.bridgeLoan.amount, input.bridgeRatePct, d, input.basis);
  if (combined !== r.bridgeLoan.interest) return lines;
  return [`${m(r.bridgeLoan.amount)} × ${input.bridgeRatePct}% × ${d} / ${input.basis} = ${m(combined)}`];
}

/** "Поступление в день 0" → "Поступление (день 0)": the day stays on one line with its number. */
function flowLabel(label: string): string {
  return label
    .replace(/ в день (\d+)$/, " (день\u00a0$1)")
    .replace(/ on day (\d+)$/, " (day\u00a0$1)")
    .replace(/ (?=\d)/g, "\u00a0");
}

function FlowColumn({
  title,
  rows,
  end,
  m,
}: {
  title: string;
  rows: Array<{ label: string; amount: number }>;
  end: { label: string; amount: number; bad?: boolean };
  m: (n: number | null | undefined, sign?: boolean) => string;
}) {
  return (
    <div className="grid content-start gap-0 rounded-card bg-bg-2 p-4">
      <p className="h4 m-0 mb-2">{title}</p>
      <dl className="m-0 grid gap-0">
        {rows.map((row, i) => (
          <div key={i} className="flex items-baseline justify-between gap-3 border-b border-line py-2 text-sm last:border-b-0">
            <dt className="min-w-0 flex-1 text-ink-2">{flowLabel(row.label)}</dt>
            <dd className="m-0 shrink-0 whitespace-nowrap text-right font-semibold tabular-nums">{m(row.amount, i > 0)}</dd>
          </div>
        ))}
        <div className={cx("mt-1 flex items-baseline justify-between gap-3 border-t-[1.5px] border-ink pt-2", end.bad && "text-red-ink")}>
          <dt className="min-w-0 font-semibold">{end.label}</dt>
          <dd className="num m-0 shrink-0 text-lg">{m(end.amount)}</dd>
        </div>
      </dl>
    </div>
  );
}

function CostLine({ label, formula, amount }: { label: string; formula: string | null; amount: string }) {
  return (
    <li className="flex items-start justify-between gap-4 border-b border-line py-3 last:border-b-0">
      <div className="min-w-0">
        <p className="m-0 font-semibold">{label}</p>
        {formula ? <p className="m-0 mt-1 whitespace-pre-line text-sm text-ink-3 tabular-nums [overflow-wrap:anywhere]">{formula}</p> : null}
      </div>
      <span className="num shrink-0 text-lg">{amount}</span>
    </li>
  );
}

function InterestBars({ input, m, lang }: { input: DelayScenarioInput; m: (n: number | null | undefined) => string; lang: Lang }) {
  const { t } = useI18n();
  const rows = interestTable(input.loanToRepay, input.loanRatePct, chartDays(input.delayDays), input.basis);
  const max = Math.max(...rows.map((r) => r.interest), 0.01);
  return (
    <Card className="grid gap-3" aria-labelledby="calc-bars-h">
      <h3 id="calc-bars-h" className="h4">
        {t("tools.calc.barsTitle")}
      </h3>
      <ul className="m-0 grid list-none gap-2 p-0">
        {rows.map((row) => {
          const cur = row.days === input.delayDays;
          return (
            <li key={row.days} className="grid grid-cols-[64px_minmax(0,1fr)_auto] items-center gap-3 text-sm">
              <span className={cx("tabular-nums", cur ? "font-bold text-blue" : "text-ink-3")}>{t("common.days", { n: row.days })}</span>
              <span className="h-3 overflow-hidden rounded-pill bg-bg-2" aria-hidden="true">
                <span className={cx("block h-full rounded-pill", cur ? "bg-blue" : "bg-ink")} style={{ width: `${Math.max(2, (row.interest / max) * 100)}%` }} />
              </span>
              <span className={cx("min-w-[7.5em] text-right font-semibold tabular-nums", cur && "text-blue")}>{m(row.interest)}</span>
            </li>
          );
        })}
      </ul>
      <p className="m-0 text-sm text-ink-3">
        {t("tools.calc.barsNote", { loan: m(input.loanToRepay), rate: num(input.loanRatePct, lang) })}
      </p>
    </Card>
  );
}

function Savings({
  input,
  m,
  savingTo,
  setSavingTo,
}: {
  input: DelayScenarioInput;
  m: (n: number | null | undefined) => string;
  savingTo: string;
  setSavingTo: (v: string) => void;
}) {
  const { t } = useI18n();
  const from = input.delayDays;
  const to = parseInt0(savingTo);
  const valid = to !== null && to >= 0 && to < from;
  const saving = valid ? delaySavings(input.loanToRepay, input.loanRatePct, from, to, input.basis) : null;
  const a = simpleInterest(input.loanToRepay, input.loanRatePct, from, input.basis);
  const b = valid ? simpleInterest(input.loanToRepay, input.loanRatePct, to, input.basis) : 0;
  return (
    <Card className="grid gap-3" aria-labelledby="calc-save-h">
      <h3 id="calc-save-h" className="h4">
        {t("tools.calc.savingTitle")}
      </h3>
      <Field label={t("tools.calc.savingTo", { n: from })} hint={to !== null && to >= from ? t("tools.calc.savingBad", { n: from }) : undefined}>
        <Input inputMode="numeric" autoComplete="off" placeholder={t("tools.calc.ph.savingTo")} suffix={t("tools.unit.days")} value={savingTo} onChange={(e) => setSavingTo(e.target.value)} />
      </Field>
      <ChipGroup label={t("tools.calc.savingTo", { n: from })}>
        {SAVING_CHIPS.filter((d) => d < from).map((d) => (
          <Chip key={d} selected={to === d} onClick={() => setSavingTo(String(d))}>
            {t("common.days", { n: d })}
          </Chip>
        ))}
      </ChipGroup>
      {saving !== null ? (
        <div className="grid gap-1 rounded-card bg-bg-2 p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <span className="font-semibold">{t("tools.calc.savingResult", { from, to: to ?? 0 })}</span>
            <span className="num text-2xl">{m(saving)}</span>
          </div>
          <p className="m-0 text-sm text-ink-3 tabular-nums">
            {m(a)} − {m(b)} = {m(saving)}
          </p>
        </div>
      ) : null}
      <p className="m-0 text-sm text-ink-3">{t("tools.calc.savingNote")}</p>
    </Card>
  );
}
