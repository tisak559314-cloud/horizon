"use client";
import { useState } from "react";
import { api } from "@/lib/api-client";
import { fieldName } from "@/lib/engine/messages";
import { fmtDate, useI18n } from "@/lib/i18n";
import type {
  Fact,
  FactHistoryEntry,
  FactStatus,
  FactValueType,
  Lang,
} from "@/lib/types";
import { Button } from "@/components/ui/Button";
import { Field, Input, Select, Textarea } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { cx } from "@/components/ui/utils";
import { tashkentParts } from "@/components/shell/format";
import { formatValue, groupFacts, parseUserNumber } from "./helpers";
import { errText, useFocusFirstField } from "./useDeal";

type T = (k: string, v?: Record<string, string | number>) => string;

const STATUS_TEXT: Record<FactStatus, string> = {
  extracted: "text-ink-3",
  confirmed: "text-mint-ink",
  unreadable: "text-amber-ink",
  missing: "text-red-ink",
};

/** Localized field name: deal dictionary first (fields the engine has no name for), then the engine's names. */
export function fieldLabel(field: string, t: T, lang: Lang): string {
  const key = `deal.field.${field}`;
  const own = t(key);
  const name = own !== key ? own : fieldName(field, lang);
  return name ? name[0].toUpperCase() + name.slice(1) : field;
}

/** Fields referenced by open findings: key `${field}|${itemKey}` → finding number and a link to it. */
export type FactFlags = Map<string, { n: string; href: string }>;

export function factFlagKey(field: string, itemKey: string | null): string {
  return `${field}|${itemKey ?? ""}`;
}

export function FactsPanel({
  facts,
  history,
  onFactUpdated,
  flags,
}: {
  facts: Fact[];
  history: FactHistoryEntry[];
  onFactUpdated: (f: Fact, h: FactHistoryEntry[]) => void;
  flags?: FactFlags;
}) {
  const { t, lang } = useI18n();
  const toast = useToast();
  const [editing, setEditing] = useState<Fact | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const { header, items } = groupFacts(facts);
  const problems = facts.filter(
    (f) => f.status === "unreadable" || f.status === "missing",
  ).length;
  const unconfirmed = facts.filter((f) => f.status === "extracted").length;
  // open findings of the latest check that point at this document — counted as findings, not as fields: two red
  // rows of the same «Замечание 01» are one discrepancy, as on the «Сверка» tab and in the report
  const flaggedFindings = flags
    ? [...new Set(facts.map((f) => flags.get(factFlagKey(f.field, f.itemKey))?.n).filter((n): n is string => !!n))].sort()
    : [];
  const allConfirmed = problems === 0 && unconfirmed === 0 && facts.length > 0;

  const confirm = async (f: Fact) => {
    setBusy(f.id);
    try {
      const r = await api<{ fact: Fact; history: FactHistoryEntry[] }>(
        `/api/facts/${encodeURIComponent(f.id)}`,
        {
          method: "PATCH",
          body: { status: "confirmed", value: f.value },
        },
      );
      onFactUpdated(r.fact, r.history);
      toast.success(t("deal.facts.confirmedToast"));
    } catch (e) {
      toast.error(t("common.error"), errText(e, ""));
    } finally {
      setBusy(null);
    }
  };

  const rows = (list: Fact[]) => (
    <FactRows
      list={list}
      flags={flags}
      busy={busy}
      onConfirm={(f) => void confirm(f)}
      onEdit={setEditing}
    />
  );

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap gap-2">
        {problems > 0 && (
          <span className="pill pill-warn">
            {t("deal.facts.problems", { n: problems })}
          </span>
        )}
        {unconfirmed > 0 && (
          <span className="pill pill-na">
            {t("deal.facts.unconfirmed", { n: unconfirmed })}
          </span>
        )}
        {/* the reading and the check are two different things: green for what was confirmed, red only for the findings */}
        {allConfirmed ? <span className="pill pill-ok">{t("deal.facts.allConfirmed")}</span> : null}
        {flaggedFindings.length > 0 ? (
          <span className="pill pill-bad">
            <span className="dot" aria-hidden="true" />
            {flaggedFindings.length === 1
              ? t("deal.facts.flag", { n: flaggedFindings[0] })
              : t("deal.facts.findingsN", { n: flaggedFindings.length })}
          </span>
        ) : null}
      </div>

      {facts.length === 0 ? (
        <p className="m-0 text-ink-3">{t("deal.facts.none")}</p>
      ) : (
        <>
          <section aria-labelledby="hdr-facts">
            <h3
              id="hdr-facts"
              className="mb-2 font-display text-[0.8rem] font-bold tracking-[0.04em] text-ink-3 uppercase"
            >
              {t("deal.facts.header")}
            </h3>
            {rows(header)}
          </section>
          {items.map((it) => (
            <section key={it.itemKey} aria-labelledby={`item-${it.itemKey}`}>
              <h3
                id={`item-${it.itemKey}`}
                className="mb-2 font-display text-[0.8rem] font-bold tracking-[0.04em] text-ink-3 uppercase"
              >
                {t("deal.facts.item", { n: it.itemKey })}
              </h3>
              {rows(it.facts)}
            </section>
          ))}
        </>
      )}

      {history.length > 0 && (
        <section
          aria-labelledby="fact-hist"
          className="rounded-card border border-line bg-bg-2 p-4"
        >
          <h3 id="fact-hist" className="h4 mb-2">
            {t("deal.facts.history")}
          </h3>
          <ul
            className="m-0 grid gap-2 p-0 text-sm"
            style={{ listStyle: "none" }}
          >
            {[...history]
              .sort((a, b) => b.at.localeCompare(a.at))
              .map((h) => {
                const f = facts.find((x) => x.id === h.factId);
                const w = tashkentParts(h.at);
                const yn = { yes: t("common.yes"), no: t("common.no") };
                return (
                  <li key={h.id} className="grid gap-0.5">
                    <span>
                      <strong>
                        {f ? fieldLabel(f.field, t, lang) : h.factId}
                      </strong>
                      {f?.itemKey
                        ? ` · ${t("deal.facts.item", { n: f.itemKey })}`
                        : ""}
                      :{" "}
                      <span className="tabular-nums">
                        {formatValue(h.oldValue, lang, yn, f?.valueType)} →{" "}
                        {formatValue(h.newValue, lang, yn, f?.valueType)}
                      </span>{" "}
                      <span className="text-ink-3">
                        ({t(`fact.status.${h.oldStatus}`)} →{" "}
                        {t(`fact.status.${h.newStatus}`)})
                      </span>
                    </span>
                    <span className="text-xs text-ink-3">
                      {fmtDate(w.day)} {w.time}
                      {h.reason
                        ? ` · ${t("deal.facts.reasonShort")}: ${h.reason}`
                        : ""}
                    </span>
                  </li>
                );
              })}
          </ul>
        </section>
      )}

      <FixModal
        fact={editing}
        onClose={() => setEditing(null)}
        onSaved={onFactUpdated}
      />
    </div>
  );
}

/**
 * Facts as rows. The panel measures its own width (container query), not the screen:
 * - wide (≥ 32rem): field with «как в документе» under it · the value · actions;
 * - narrow (phones, a narrow column): the field, the value under it, then «В документе: …» — label over value.
 * Rows are divided by lines; problem rows are tinted; fields an open finding points at get a red rule.
 */
function FactRows({
  list,
  flags,
  busy,
  onConfirm,
  onEdit,
}: {
  list: Fact[];
  flags?: FactFlags;
  busy: string | null;
  onConfirm: (f: Fact) => void;
  onEdit: (f: Fact) => void;
}) {
  const { t, lang } = useI18n();
  const yn = { yes: t("common.yes"), no: t("common.no") };
  if (list.length === 0) return <p className="m-0 text-sm text-ink-3">—</p>;
  const cols = "@lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_auto]";
  // every value from one page → say the page once in the column title instead of on each row
  const pages = new Set(list.map((f) => f.page).filter((p) => p != null));
  const onePage = pages.size === 1 ? [...pages][0] : null;
  return (
    <div className="@container overflow-hidden rounded-card border border-line">
      <div
        className={cx(
          "hidden gap-4 border-b border-line bg-bg-2 px-4 py-2 text-[0.75rem] font-semibold tracking-wide text-ink-3 uppercase @lg:grid",
          cols,
        )}
        aria-hidden="true"
      >
        <span>
          {t("deal.facts.field")}
          <span className="font-normal normal-case">
            {" "}
            · {t("deal.facts.raw").toLowerCase()}
            {onePage != null ? `, ${t("deal.check.page", { n: onePage })}` : ""}
          </span>
        </span>
        <span>{t("deal.facts.value")}</span>
        <span className="w-[5.25rem]" />
      </div>
      <ul className="m-0 grid p-0" style={{ listStyle: "none" }}>
        {list.map((f) => {
          const problem = f.status === "unreadable" || f.status === "missing";
          const canConfirm =
            f.status !== "confirmed" && !problem && f.value !== null;
          const flag = flags?.get(factFlagKey(f.field, f.itemKey));
          const label = fieldLabel(f.field, t, lang);
          // the status is said once in the panel header when everything is confirmed — rows show only exceptions
          const showStatus = f.status !== "confirmed";
          const raw = f.rawText ?? f.quote ?? "—";
          const shown = formatValue(f.value, lang, yn, f.valueType);
          // «как в документе» only when it says something the value does not (or the row has a remark)
          const showRaw = !!flag || problem || !sameText(raw, shown, f.unit);
          return (
            <li
              key={f.id}
              className={cx(
                "grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 border-b border-line px-4 py-3 last:border-b-0 @lg:items-center",
                cols,
                flag && "border-l-4 border-l-red pl-3",
                f.status === "unreadable"
                  ? "bg-amber-soft"
                  : f.status === "missing"
                    ? "bg-red-soft"
                    : flag
                      ? "bg-red-soft/40"
                      : "bg-paper",
              )}
            >
              {/* field (+ exceptions) — col 1, row 1 */}
              <div className="col-start-1 row-start-1 min-w-0 self-center">
                <div className="text-[0.85rem] leading-snug font-semibold text-ink-2 @lg:text-[0.92rem] @lg:text-ink">{label}</div>
                {showStatus || f.source === "manual" || flag ? (
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[0.8rem] text-ink-3">
                    {showStatus ? (
                      <span className={cx("inline-flex items-center gap-1.5 font-semibold", STATUS_TEXT[f.status])}>
                        <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
                        {t(`fact.status.${f.status}`)}
                      </span>
                    ) : null}
                    {f.source === "manual" ? <span>{t("deal.facts.manual")}</span> : null}
                    {flag ? (
                      <a href={flag.href} className="inline-flex min-h-10 items-center gap-1 font-semibold text-red-ink hover:underline @lg:min-h-8">
                        <Icon name="alert" size={13} />
                        {t("deal.facts.flag", { n: flag.n })}
                      </a>
                    ) : null}
                  </div>
                ) : null}
              </div>
              {/* value — narrow: under the field; wide: its own column */}
              <div className="col-start-1 row-start-2 mt-1 min-w-0 @lg:col-start-2 @lg:row-span-2 @lg:row-start-1 @lg:mt-0 @lg:self-center">
                <div className="text-[1.02rem] leading-snug font-bold break-words tabular-nums @lg:text-[0.98rem]">
                  {shown}
                  {f.unit && f.value !== null ? (
                    <span className="ml-1 font-semibold text-ink-3">{f.unit}</span>
                  ) : null}
                </div>
                {f.note ? <div className="mt-0.5 text-[0.8rem] text-ink-3">{f.note}</div> : null}
              </div>
              {/* as written in the document — narrow: last line; wide: under the field */}
              <div className={cx("col-start-1 row-start-3 mt-1 min-w-0 text-[0.8rem] leading-snug break-words text-ink-3 @lg:row-start-2", !showRaw && "hidden")}>
                <span className="@lg:hidden">{t("deal.facts.raw")}: </span>
                <span className="font-mono text-ink-2">{raw}</span>
                {f.page != null && onePage == null ? (
                  <span className="ml-1.5 whitespace-nowrap">· {t("deal.check.page", { n: f.page })}</span>
                ) : null}
              </div>
              <div className="col-start-2 row-span-3 row-start-1 flex items-center justify-end gap-1.5 self-start @lg:col-start-3 @lg:row-span-2 @lg:min-w-[5.25rem] @lg:self-center">
                {canConfirm ? (
                  <Button
                    size="s"
                    iconOnly
                    icon="check"
                    loading={busy === f.id}
                    onClick={() => onConfirm(f)}
                    aria-label={`${t("btn.confirm")}: ${label}`}
                    title={t("btn.confirm")}
                  />
                ) : null}
                {problem ? (
                  <Button size="s" variant="dark" icon="edit" onClick={() => onEdit(f)}>
                    {t("deal.facts.enter")}
                  </Button>
                ) : (
                  <Button
                    size="s"
                    variant="ghost"
                    iconOnly
                    icon="edit"
                    onClick={() => onEdit(f)}
                    aria-label={`${t("deal.facts.fix")}: ${label}`}
                    title={t("deal.facts.fix")}
                  />
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Same text, ignoring case, spaces and punctuation (with or without the unit on either side). */
export function sameText(raw: string, shown: string, unit?: string | null): boolean {
  const n = (x: string) => x.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const r = n(raw);
  if (!r) return true;
  const v = n(shown);
  const u = unit ? n(unit) : "";
  return r === v || (!!u && (r === v + u || r === u + v));
}

function inputValue(f: Fact): string {
  if (f.value === null || f.value === undefined) return "";
  // numbers as on the page: «100 000», «12,5» (parseUserNumber reads both back)
  if (typeof f.value === "number")
    return String(f.value)
      .replace(".", ",")
      .replace(/^(-?\d+)/, (i) => i.replace(/\B(?=(\d{3})+(?!\d))/g, " "));
  return String(f.value);
}

function FixModal({
  fact,
  onClose,
  onSaved,
}: {
  fact: Fact | null;
  onClose: () => void;
  onSaved: (f: Fact, h: FactHistoryEntry[]) => void;
}) {
  const { t, lang } = useI18n();
  const toast = useToast();
  const [value, setValue] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [lastId, setLastId] = useState<string | null>(null);
  useFocusFirstField(!!fact);
  if ((fact?.id ?? null) !== lastId) {
    setLastId(fact?.id ?? null);
    setValue(fact ? inputValue(fact) : "");
    setReason("");
  }
  if (!fact) return <Modal open={false} onClose={onClose} title="" />;

  const vt: FactValueType = fact.valueType;
  const numeric =
    vt === "number" || vt === "money" || vt === "weight" || vt === "quantity";
  const parsed: string | number | boolean | null = numeric
    ? parseUserNumber(value)
    : vt === "boolean"
      ? value === "true"
        ? true
        : value === "false"
          ? false
          : null
      : value.trim() || null;
  const invalid =
    (typeof parsed === "number" && Number.isNaN(parsed)) ||
    (vt === "date" && !!value && !/^\d{4}-\d{2}-\d{2}$/.test(value));
  const canSave = !invalid && reason.trim().length > 0 && parsed !== null;

  const save = async () => {
    if (!canSave) return;
    setBusy(true);
    try {
      const r = await api<{ fact: Fact; history: FactHistoryEntry[] }>(
        `/api/facts/${encodeURIComponent(fact.id)}`,
        {
          method: "PATCH",
          body: { value: parsed, status: "confirmed", note: reason.trim() },
        },
      );
      onSaved(r.fact, r.history);
      toast.success(t("deal.facts.savedToast"));
      onClose();
    } catch (e) {
      toast.error(t("common.error"), errText(e, ""));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={`${fieldLabel(fact.field, t, lang)}${fact.itemKey ? ` · ${t("deal.facts.item", { n: fact.itemKey })}` : ""}`}
      footer={
        <>
          {!canSave && !reason.trim() ? (
            <span className="mr-auto self-center text-[0.8rem] text-ink-3">{t("deal.facts.needReason")}</span>
          ) : null}
          <Button onClick={onClose}>{t("btn.cancel")}</Button>
          <Button
            variant="dark"
            icon="check"
            loading={busy}
            disabled={!canSave}
            onClick={() => void save()}
          >
            {t("btn.save")}
          </Button>
        </>
      }
    >
      <div className="notice mb-4 items-start">
        <Icon name="info" size={18} className="mt-0.5 flex-none" />
        <span>{t("deal.facts.fixHint")}</span>
      </div>
      <dl className="m-0 mb-4 grid gap-1 text-sm">
        <dt className="text-ink-3">{t("deal.facts.raw")}</dt>
        <dd className="m-0 font-mono text-[0.85rem] break-words">
          {fact.rawText ?? fact.quote ?? "—"}
        </dd>
        {fact.page != null ? (
          <dd className="m-0 text-xs text-ink-3">
            {t("deal.check.page", { n: fact.page })}
          </dd>
        ) : null}
      </dl>
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field
          label={t("deal.facts.newValue")}
          error={invalid ? t("deal.terms.badNumber") : undefined}
          hint={numeric ? t("deal.facts.numberHint") : undefined}
        >
          {vt === "boolean" ? (
            <Select value={value} onChange={(e) => setValue(e.target.value)}>
              <option value="">—</option>
              <option value="true">{t("common.yes")}</option>
              <option value="false">{t("common.no")}</option>
            </Select>
          ) : vt === "date" ? (
            <Input
              type="date"
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          ) : (
            <Input
              value={value}
              onChange={(e) => setValue(e.target.value)}
              inputMode={numeric ? "decimal" : undefined}
              suffix={fact.unit ?? undefined}
              autoFocus
            />
          )}
        </Field>
        <Field label={t("deal.facts.reason")} hint={t("deal.facts.reasonHint")}>
          <Textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={1000}
            rows={3}
          />
        </Field>
      </form>
    </Modal>
  );
}
