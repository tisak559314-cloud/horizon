"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { api } from "@/lib/api-client";
import { useT } from "@/lib/i18n";
import type { BankRole, DealDetail, Lang, TransportMode } from "@/lib/types";
import { Button } from "@/components/ui/Button";
import { Field, Input, Select } from "@/components/ui/Field";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { cx } from "@/components/ui/utils";
import { DateInput } from "@/components/tools/DateInput";
import { type PrimaryActionId } from "./helpers";
import { errText, useFocusFirstField } from "./useDeal";

export interface DealPrimary {
  id: PrimaryActionId;
  onClick?: () => void;
  href?: string;
  loading?: boolean;
}

export interface DealHeaderProps {
  detail: DealDetail;
  /** The one black action, chosen from the deal state (see primaryAction); null — none (no LC yet). */
  primary: DealPrimary | null;
  onChanged: () => void;
}

const PRIMARY_ICON: Record<PrimaryActionId, IconName> = {
  uploadLc: "upload",
  uploadDocs: "upload",
  check: "shield",
  toFinding: "arrow-right",
  report: "print",
};

/**
 * Deal title + one meta line (LC, mode, bank, transport) on the left; the one primary action and the «⋯» menu
 * on the right. Sized like the tool tabs' frame (DealToolFrame) so switching tabs does not make the page jump;
 * the readiness card lives on «Обзор» under the tabs.
 */
export function DealHeader({ detail, primary, onChanged }: DealHeaderProps) {
  const t = useT();
  const { deal } = detail;
  const summary = detail.latestRun?.result?.summary;
  const primaryLabel = (id: PrimaryActionId): string => {
    if (id !== "toFinding") return t(`deal.primary.${id}`);
    const d = summary?.discrepancy ?? 0;
    if (d > 1) return t("deal.primary.toDiscrepancies", { n: d });
    if (d === 1) return t("deal.primary.toDiscrepancy");
    return t("deal.primary.toReview", { n: summary?.needs_review ?? 0 });
  };

  return (
    <header className="grid gap-1.5 pt-4 pb-2 md:gap-2 md:pt-6">
      <Link
        href="/deals"
        className="no-print -ml-1 inline-flex min-h-10 w-fit items-center gap-1.5 rounded-full px-1 text-sm font-semibold text-ink-3 hover:text-ink"
      >
        <Icon name="arrow-left" size={18} />
        {t("deal.backToDeals")}
      </Link>
      {/* no main action (no LC yet): only «⋯» — it stays beside the title instead of taking a row of its own */}
      <div className={cx("flex justify-between gap-x-6 gap-y-3", primary ? "flex-wrap items-end" : "items-start gap-x-4")}>
        <div className="grid min-w-0 max-w-full flex-[1_1_28rem] gap-2">
          <h1 className="m-0 min-w-0 font-display text-[clamp(1.35rem,2.8vw,2rem)] leading-[1.08] font-extrabold tracking-[-0.04em] break-words [text-wrap:balance]">
            {deal.title}
          </h1>
          <DealMeta detail={detail} />
        </div>
        <div className="no-print flex flex-none items-center gap-2">
          {primary?.href ? (
            <Button variant="dark" icon={PRIMARY_ICON[primary.id]} href={primary.href}>
              {primaryLabel(primary.id)}
            </Button>
          ) : primary ? (
            <Button variant="dark" icon={PRIMARY_ICON[primary.id]} loading={primary.loading} onClick={primary.onClick}>
              {primaryLabel(primary.id)}
            </Button>
          ) : null}
          <DealMenu detail={detail} onChanged={onChanged} />
        </div>
      </div>
    </header>
  );
}

/**
 * The deal's identity line: LC number (when the title does not already say it), «не подтверждён», the mode, the
 * bank and the transport. Items wrap with a gap only, so every row starts at the same left edge.
 * Exported for the tool tabs' frame, so all six tabs carry the same header.
 */
export function DealMeta({ detail, className }: { detail: DealDetail; className?: string }) {
  const t = useT();
  const { deal, lc } = detail;
  const lcNumber = deal.lcNumber ?? detail.effectiveTerms?.lcNumber ?? null;
  // the title usually starts with the LC number already — then the lime LC badge would only repeat it
  const lcInTitle = !!lcNumber && deal.title.replace(/\s/g, "").toUpperCase().includes(lcNumber.replace(/\s/g, "").toUpperCase());
  const bank = deal.bankName
    ? `${deal.bankName} · ${t(`bankRole.${deal.bankRole}`).toLowerCase()}`
    : deal.bankRole !== "unknown"
      ? t(`bankRole.${deal.bankRole}`)
      : null;
  const items: Array<{ key: string; node: ReactNode }> = [];
  if (!lcNumber)
    items.push({
      key: "nolc",
      node: <span className="rounded-pill bg-amber-soft px-2.5 py-0.5 text-[0.8rem] font-bold text-amber-ink">{t("deal.noLc")}</span>,
    });
  else if (!lcInTitle)
    items.push({
      key: "lc",
      node: (
        <span className="rounded-pill border-[1.5px] border-ink bg-lime px-2.5 py-0.5 font-display text-[0.75rem] font-bold tracking-[-0.01em] text-ink tabular-nums">
          {/^LC/i.test(lcNumber) ? lcNumber : `LC ${lcNumber}`}
        </span>
      ),
    });
  if (lc && !lc.confirmed)
    items.push({
      key: "unconf",
      node: <span className="rounded-pill bg-amber-soft px-2.5 py-0.5 text-[0.8rem] font-bold text-amber-ink">{t("deal.terms.unconfirmedShort")}</span>,
    });
  const plain: Array<{ icon: IconName; text: string }> = [
    { icon: deal.mode === "roadmap" ? "calendar" : "shield", text: t(`mode.${deal.mode}`) },
    ...(bank ? [{ icon: "stamp" as const, text: bank }] : []),
    { icon: "truck", text: t(`transport.${deal.transportMode}`) },
  ];
  for (const m of plain)
    items.push({
      key: m.text,
      node: (
        <>
          <Icon name={m.icon} size={15} className="flex-none opacity-70" />
          {m.text}
        </>
      ),
    });
  return (
    <ul className={cx("m-0 flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1.5 p-0 text-[0.9rem] text-ink-3", className)} style={{ listStyle: "none" }}>
      {items.map((it) => (
        <li key={it.key} className="inline-flex min-w-0 items-center gap-1.5 break-words">
          {it.node}
        </li>
      ))}
    </ul>
  );
}

const BANK_ROLES: BankRole[] = [
  "advising",
  "nominated",
  "confirming",
  "negotiating",
  "paying",
  "issuing",
  "unknown",
];
const TRANSPORTS: TransportMode[] = [
  "road",
  "sea",
  "air",
  "rail",
  "multimodal",
];
const LANGS: Lang[] = ["ru", "uz", "en"];
/** Same bank list and labels as the new-deal form, so both places read alike. */
const KNOWN_BANKS = ["KDB Bank Uzbekistan", "Trustbank"];

function settingsForm(detail: DealDetail) {
  const d = detail.deal;
  const known = d.bankName && KNOWN_BANKS.includes(d.bankName) ? d.bankName : null;
  return {
    bankChoice: known ?? (d.bankName ? "OTHER" : ""),
    bankName: d.bankName ?? "",
    bankRole: d.bankRole,
    transportMode: d.transportMode,
    reportLanguage: d.reportLanguage,
    plannedShipmentDate: d.plannedShipmentDate ?? "",
    plannedPresentationDate: d.plannedPresentationDate ?? "",
  };
}

function DealMenu({
  detail,
  onChanged,
}: {
  detail: DealDetail;
  onChanged: () => void;
}) {
  const t = useT();
  const toast = useToast();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [title, setTitle] = useState(detail.deal.title);
  const [form, setForm] = useState(() => settingsForm(detail));
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useFocusFirstField(renaming);
  useFocusFirstField(deleting);
  // a half-typed date («12.1») is not sent — the field says so and «Сохранить» waits
  const isBad = (v: string) => v !== "" && !/^\d{4}-\d{2}-\d{2}$/.test(v);
  const badShip = isBad(form.plannedShipmentDate);
  const badPres = isBad(form.plannedPresentationDate);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node))
        setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const rename = async () => {
    const v = title.trim();
    if (!v || badShip || badPres) return;
    setBusy(true);
    try {
      // Only changed fields are sent: date / transport changes re-run the roadmap on the server.
      const d = detail.deal;
      const body: Record<string, unknown> = {};
      if (v !== d.title) body.title = v;
      const bankName =
        form.bankChoice === "OTHER"
          ? form.bankName.trim() || null
          : form.bankChoice || null;
      if (bankName !== d.bankName) body.bankName = bankName;
      if (form.bankRole !== d.bankRole) body.bankRole = form.bankRole;
      if (form.transportMode !== d.transportMode)
        body.transportMode = form.transportMode;
      if (form.reportLanguage !== d.reportLanguage)
        body.reportLanguage = form.reportLanguage;
      const ship = form.plannedShipmentDate || null;
      if (ship !== d.plannedShipmentDate) body.plannedShipmentDate = ship;
      const pres = form.plannedPresentationDate || null;
      if (pres !== d.plannedPresentationDate)
        body.plannedPresentationDate = pres;
      if (Object.keys(body).length)
        await api(`/api/deals/${encodeURIComponent(d.id)}`, {
          method: "PATCH",
          body,
        });
      toast.success(t("common.saved"));
      setRenaming(false);
      onChanged();
    } catch (e) {
      toast.error(t("common.error"), errText(e, ""));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      await api(`/api/deals/${encodeURIComponent(detail.deal.id)}`, {
        method: "DELETE",
      });
      toast.success(t("deal.menu.deleted"));
      router.push("/deals");
    } catch (e) {
      toast.error(t("common.error"), errText(e, ""));
      setBusy(false);
    }
  };

  return (
    <div className="dropdown" ref={ref}>
      <Button
        iconOnly
        aria-label={t("deal.menu.label")}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span aria-hidden="true" className="text-xl leading-none font-bold">
          ⋯
        </span>
      </Button>
      {open && (
        <div className="dropdown-menu" role="menu">
          <button
            type="button"
            role="menuitem"
            className="dropdown-item"
            onClick={() => {
              setOpen(false);
              setTitle(detail.deal.title);
              setForm(settingsForm(detail));
              setRenaming(true);
            }}
          >
            <Icon name="edit" size={18} />
            {t("deal.menu.rename")}
          </button>
          <a
            role="menuitem"
            className="dropdown-item"
            href={`/api/deals/${encodeURIComponent(detail.deal.id)}/calendar.ics`}
            download
            onClick={() => setOpen(false)}
          >
            <Icon name="calendar" size={18} />
            {t("deal.action.ics")}
          </a>
          <button
            type="button"
            role="menuitem"
            className="dropdown-item text-red-ink"
            onClick={() => {
              setOpen(false);
              setDeleting(true);
            }}
          >
            <Icon name="trash" size={18} />
            {t("deal.menu.delete")}
          </button>
        </div>
      )}

      <Modal
        open={renaming}
        onClose={() => setRenaming(false)}
        title={t("deal.menu.rename")}
        footer={
          <>
            <Button onClick={() => setRenaming(false)}>
              {t("btn.cancel")}
            </Button>
            <Button
              variant="dark"
              loading={busy}
              disabled={!title.trim() || badShip || badPres}
              onClick={() => void rename()}
            >
              {t("btn.save")}
            </Button>
          </>
        }
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void rename();
          }}
        >
          <div className="grid gap-4">
            <Field label={t("deal.menu.titleLabel")}>
              <Input
                value={title}
                maxLength={200}
                onChange={(e) => setTitle(e.target.value)}
                autoFocus
              />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t("new.bank")}>
                <Select
                  value={form.bankChoice}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, bankChoice: e.target.value }))
                  }
                >
                  <option value="">{t("new.bank.choose")}</option>
                  {KNOWN_BANKS.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                  <option value="OTHER">{t("new.bank.other")}</option>
                </Select>
              </Field>
              {form.bankChoice === "OTHER" ? (
                <Field label={t("new.bankOther")}>
                  <Input
                    value={form.bankName}
                    maxLength={200}
                    placeholder={t("new.bankOtherPh")}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, bankName: e.target.value }))
                    }
                  />
                </Field>
              ) : null}
              <Field label={t("new.bankRole")}>
                <Select
                  value={form.bankRole}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      bankRole: e.target.value as BankRole,
                    }))
                  }
                >
                  {BANK_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {t(`bankRole.${r}`)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t("new.transport")}>
                <Select
                  value={form.transportMode}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      transportMode: e.target.value as TransportMode,
                    }))
                  }
                >
                  {TRANSPORTS.map((m) => (
                    <option key={m} value={m}>
                      {t(`transport.${m}`)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t("deal.settings.shipment")} error={badShip ? t("deal.form.badDate") : undefined}>
                <DateInput
                  placeholder={t("tools.b.datePh")}
                  pickLabel={t("tools.b.datePick")}
                  value={form.plannedShipmentDate}
                  onChange={(v) => setForm((f) => ({ ...f, plannedShipmentDate: v }))}
                />
              </Field>
              <Field
                label={t("deal.settings.presentation")}
                hint={badPres ? undefined : t("deal.settings.presentationHint")}
                error={badPres ? t("deal.form.badDate") : undefined}
              >
                <DateInput
                  placeholder={t("tools.b.datePh")}
                  pickLabel={t("tools.b.datePick")}
                  value={form.plannedPresentationDate}
                  onChange={(v) => setForm((f) => ({ ...f, plannedPresentationDate: v }))}
                />
              </Field>
              <Field label={t("deal.settings.reportLang")}>
                <Select
                  value={form.reportLanguage}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      reportLanguage: e.target.value as Lang,
                    }))
                  }
                >
                  {LANGS.map((l) => (
                    <option key={l} value={l}>
                      {t(`lang.${l}`)}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          </div>
          <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
        </form>
      </Modal>

      <Modal
        open={deleting}
        onClose={() => setDeleting(false)}
        title={t("deal.menu.deleteTitle")}
        footer={
          <>
            <Button data-autofocus onClick={() => setDeleting(false)}>
              {t("btn.cancel")}
            </Button>
            <Button
              variant="danger"
              icon="trash"
              loading={busy}
              onClick={() => void remove()}
            >
              {t("btn.delete")}
            </Button>
          </>
        }
      >
        <p className="m-0">
          {t("deal.menu.deleteText", { title: detail.deal.title })}
        </p>
      </Modal>
    </div>
  );
}
