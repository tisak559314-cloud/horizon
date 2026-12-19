"use client";
import { useState, type ReactNode } from "react";
import { api } from "@/lib/api-client";
import { fmtDate, fmtNumber, useI18n } from "@/lib/i18n";
import type {
  LcAmendment,
  LcTerms,
  LcVersion,
  PaymentTerms,
  Qualifier,
} from "@/lib/types";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Field, Input, Select, Textarea } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { amendedFields, parseUserNumber } from "./helpers";
import { SourceTip } from "./SourceTip";
import { errText, useFocusFirstField } from "./useDeal";

type T = (k: string, v?: Record<string, string | number>) => string;

function qualifier(t: T, q: Qualifier): string {
  return q && q !== "exact" ? t(`deal.qualifier.${q}`) + " " : "";
}

function tolerance(tol: { plus: number; minus: number } | null): string {
  if (!tol) return "";
  return tol.plus === tol.minus
    ? ` ±${tol.plus}%`
    : ` +${tol.plus}% / −${tol.minus}%`;
}

interface Row {
  key: string;
  label: string;
  value: ReactNode;
  sources: string[];
}

/** LC terms with per-value «источник» popovers, amended-field marks and the confirm / edit flow. */
/**
 * Display only: an all-caps place from the LC («TASHKENT, UZBEKISTAN») reads as «Tashkent, Uzbekistan».
 * Short words (≤ 3 letters: UAE, USA, FCA) and anything already in mixed case stay as they are.
 */
export function placeCase(s: string): string {
  if (s !== s.toUpperCase() || !/\p{Lu}{4}/u.test(s)) return s;
  return s.replace(/\p{L}+/gu, (w) => (w.length <= 3 ? w : w[0] + w.slice(1).toLowerCase()));
}

/**
 * Display only: words with a hyphen («T-SHIRTS», «CMR-накладная») never break at the hyphen — each such word is
 * kept whole; the line still wraps between words. Very long tokens (document numbers) may break as usual.
 */
export function keepHyphenWords(text: string): ReactNode {
  const parts = text.split(/(\S*\p{L}-\p{L}\S*)/u);
  if (parts.length === 1) return text;
  return parts.map((p, i) =>
    i % 2 === 1 && p.length <= 24 ? (
      <span key={i} className="whitespace-nowrap">
        {p}
      </span>
    ) : (
      p
    ),
  );
}

export function LcTermsCard({
  dealId,
  lc,
  terms,
  amendments,
  warning = null,
  onChanged,
}: {
  dealId: string;
  lc: LcVersion;
  terms: LcTerms;
  amendments: LcAmendment[];
  /** the LC document was read with a warning (e.g. the AI failed, the text layer was used) — said above the terms */
  warning?: string | null;
  onChanged: () => void;
}) {
  const { t, lang } = useI18n();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const amended = amendedFields(amendments);

  const num = (n: number | null, digits = 0) =>
    n == null
      ? null
      : fmtNumber(n, lang === "uz" ? "ru" : lang, Number.isInteger(n) ? 0 : digits || 2);
  const route = [
    terms.placeOfReceipt,
    terms.portOfLoading,
    terms.portOfDischarge,
    terms.placeOfDelivery,
  ]
    .filter((x): x is string => !!x)
    .map(placeCase)
    .join(" → ");

  const rows: Row[] = [
    {
      key: "amount",
      label: t("deal.terms.amount"),
      value:
        terms.amount != null
          ? `${qualifier(t, terms.amountQualifier)}${num(terms.amount)} ${terms.currency ?? ""}${tolerance(terms.amountTolerancePct)}`
          : null,
      sources: ["amount", "currency"],
    },
    {
      key: "goodsDescription",
      label: t("deal.terms.goods"),
      value: terms.goodsDescription,
      sources: ["goodsDescription"],
    },
    {
      key: "quantity",
      label: t("deal.terms.quantity"),
      value:
        terms.quantity != null
          ? `${qualifier(t, terms.quantityQualifier)}${num(terms.quantity)} ${terms.quantityUnit ?? ""}${tolerance(terms.quantityTolerancePct)}`
          : null,
      sources: ["quantity", "quantityUnit"],
    },
    {
      key: "unitPrice",
      label: t("deal.terms.unitPrice"),
      value:
        terms.unitPrice != null
          ? `${num(terms.unitPrice, 2)} ${terms.currency ?? ""}`
          : null,
      sources: ["unitPrice"],
    },
    {
      key: "incoterms",
      label: t("deal.terms.incoterms"),
      value: terms.incoterms,
      sources: ["incoterms"],
    },
    {
      key: "partialShipments",
      label: t("deal.terms.partial"),
      value: terms.partialShipments
        ? t(`deal.terms.${terms.partialShipments}`)
        : null,
      sources: ["partialShipments"],
    },
    {
      key: "transhipment",
      label: t("deal.terms.transhipment"),
      value: terms.transhipment ? t(`deal.terms.${terms.transhipment}`) : null,
      sources: ["transhipment"],
    },
    {
      key: "route",
      label: t("deal.terms.route"),
      value: route
        ? `${route}${terms.transportMode ? ` · ${t(`transport.${terms.transportMode}`)}` : ""}`
        : null,
      sources: [
        "placeOfReceipt",
        "portOfLoading",
        "portOfDischarge",
        "placeOfDelivery",
      ],
    },
    {
      key: "issueDate",
      label: t("deal.terms.issueDate"),
      value: terms.issueDate ? fmtDate(terms.issueDate) : null,
      sources: ["issueDate"],
    },
    {
      key: "latestShipmentDate",
      label: t("deal.terms.latestShipment"),
      value: terms.latestShipmentDate
        ? fmtDate(terms.latestShipmentDate)
        : null,
      sources: ["latestShipmentDate"],
    },
    {
      key: "presentationPeriodDays",
      label: t("deal.terms.presentation"),
      value:
        terms.presentationPeriodDays != null
          ? t("deal.terms.presentationDays", {
              n: terms.presentationPeriodDays,
            })
          : t("deal.terms.presentationDefault"),
      sources: ["presentationPeriodDays"],
    },
    {
      key: "expiryDate",
      label: t("deal.terms.expiry"),
      value: terms.expiryDate
        ? `${fmtDate(terms.expiryDate)}${terms.expiryPlace ? ` · ${placeCase(terms.expiryPlace)}` : ""}`
        : null,
      sources: ["expiryDate", "expiryPlace"],
    },
    {
      key: "paymentTerms",
      label: t("deal.terms.payment"),
      value:
        terms.paymentTerms !== "unknown"
          ? `${t(`deal.pay.${terms.paymentTerms}`)}${terms.deferredDays ? ` · ${t("common.days", { n: terms.deferredDays })}` : ""}`
          : null,
      sources: ["paymentTerms", "deferredDays"],
    },
    {
      key: "issuingBank",
      label: t("deal.terms.issuingBank"),
      value: terms.issuingBank,
      sources: ["issuingBank"],
    },
    {
      key: "nominatedBank",
      label: t("deal.terms.nominatedBank"),
      value: terms.nominatedBank ?? terms.advisingBank,
      sources: ["nominatedBank", "advisingBank"],
    },
    {
      key: "applicant",
      label: t("deal.terms.applicant"),
      value: terms.applicant?.name,
      sources: ["applicant"],
    },
    {
      key: "beneficiary",
      label: t("deal.terms.beneficiary"),
      value: terms.beneficiary?.name,
      sources: ["beneficiary"],
    },
    {
      key: "applicableRules",
      label: t("deal.terms.rules"),
      value: terms.applicableRules
        ? /UCP\s*LATEST/i.test(terms.applicableRules)
          ? t("deal.terms.rulesUcpLatest")
          : terms.applicableRules
        : null,
      sources: ["applicableRules"],
    },
  ];

  const byKey = new Map(rows.map((r) => [r.key, r]));
  const pick = (keys: string[]) =>
    keys.map((k) => byKey.get(k)).filter((r): r is Row => !!r);
  // key figures: the number large, the unit small right after it (the two never part), the tolerance after that
  const keyRows: Array<Row & { big: string | null; unit: string; tol: string }> = [
    {
      ...byKey.get("amount")!,
      big: num(terms.amount),
      unit: terms.currency ?? "",
      tol: tolerance(terms.amountTolerancePct).trim(),
    },
    {
      ...byKey.get("quantity")!,
      big: num(terms.quantity),
      unit: terms.quantityUnit ?? "",
      tol: tolerance(terms.quantityTolerancePct).trim(),
    },
    {
      ...byKey.get("unitPrice")!,
      big: num(terms.unitPrice, 2),
      unit: terms.currency ?? "",
      tol: "",
    },
  ];
  const qual = {
    amount: terms.amountQualifier,
    quantity: terms.quantityQualifier,
  } as Record<string, Qualifier | undefined>;
  const groups = [
    {
      id: "goods",
      rows: pick([
        "goodsDescription",
        "incoterms",
        "partialShipments",
        "transhipment",
        "route",
      ]),
    },
    {
      id: "dates",
      rows: pick([
        "issueDate",
        "latestShipmentDate",
        "presentationPeriodDays",
        "expiryDate",
        "paymentTerms",
      ]),
    },
    {
      id: "parties",
      rows: pick([
        "beneficiary",
        "applicant",
        "issuingBank",
        "nominatedBank",
        "applicableRules",
      ]),
    },
  ];
  const sourceOf = (r: Row) =>
    r.sources
      .map((k) => terms.sources?.[k])
      .find((x) => x && (x.quote || x.page != null));
  // the LC pages the terms were read from — said once in the card header; each row shows its page on hover
  const pages = Object.values(terms.sources ?? {})
    .map((x) => x?.page)
    .filter((p): p is number => typeof p === "number");
  const pageMin = pages.length ? Math.min(...pages) : null;
  const pageMax = pages.length ? Math.max(...pages) : null;
  const isAmended = (r: Row) =>
    r.sources.some((k) => amended.has(k)) || amended.has(r.key);

  const confirm = async () => {
    setConfirming(true);
    try {
      await api(`/api/deals/${encodeURIComponent(dealId)}/lc`, {
        method: "PUT",
        body: { terms: lc.terms, confirmed: true },
      });
      toast.success(t("deal.terms.confirmedToast"));
      onChanged();
    } catch (e) {
      toast.error(t("common.error"), errText(e, ""));
    } finally {
      setConfirming(false);
    }
  };

  return (
    <Card as="section" aria-labelledby="terms-h">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="grid min-w-0 gap-1">
          <h2 id="terms-h" className="h3">
            {t("deal.terms.title")}
          </h2>
          {pageMin != null ? (
            <p className="m-0 flex items-center gap-1.5 text-[0.8rem] text-ink-3 tabular-nums">
              <Icon name="file" size={13} className="flex-none" />
              {pageMin === pageMax
                ? t("deal.terms.sourceLine1", { n: pageMin })
                : t("deal.terms.sourceLine", { a: pageMin, b: pageMax! })}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {lc.confirmed ? (
            <Badge tone="ok">
              <Icon name="check" size={14} />
              {t("deal.terms.confirmed")}
            </Badge>
          ) : null}
          <Button size="s" icon="edit" onClick={() => setEditing(true)}>
            {t("deal.terms.fix")}
          </Button>
        </div>
      </div>

      {warning ? (
        <p className="m-0 mb-4 flex items-start gap-1.5 text-[0.85rem] font-semibold text-amber-ink">
          <Icon name="alert" size={15} className="mt-0.5 flex-none" />
          <span className="min-w-0">{warning}</span>
        </p>
      ) : null}
      {!lc.confirmed && (
        <div
          className="notice notice-warn mb-5 flex-wrap items-center"
          role="status"
        >
          <Icon name="alert" size={20} className="mt-0.5 flex-none" />
          <span className="min-w-0 flex-1 basis-[16rem]">
            <strong className="block">{t("deal.terms.unconfirmed")}</strong>
            {t("deal.terms.unconfirmedText")}
          </span>
          <span className="btn-row">
            <Button
              size="s"
              variant="dark"
              icon="check"
              loading={confirming}
              onClick={() => void confirm()}
            >
              {t("deal.terms.confirm")}
            </Button>
            <Button size="s" icon="edit" onClick={() => setEditing(true)}>
              {t("deal.terms.fix")}
            </Button>
          </span>
        </div>
      )}

      {/* the three numbers the documents are checked against — in one row only when each cell has room for a big
          number with its unit (≥ 30rem of card), otherwise one per line: label left, number right */}
      <div className="@container">
      <dl className="m-0 grid gap-px overflow-hidden rounded-card border border-line bg-line @min-[30rem]:grid-cols-3">
        {keyRows.map((r) => {
          const src = sourceOf(r);
          return (
            <div
              key={r.key}
              className="group/row grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 bg-bg-2 px-4 py-3 @min-[30rem]:grid-cols-1 @min-[30rem]:content-start @min-[30rem]:px-3.5 @min-[30rem]:py-3 @min-[38rem]:px-4 @min-[38rem]:py-3.5"
            >
              <dt className="flex items-center gap-1.5 text-[0.8rem] font-semibold text-ink-3">
                <span className="min-w-0 @min-[30rem]:truncate">{r.label}</span>
                {isAmended(r) ? (
                  <Badge tone="info">{t("deal.terms.amended")}</Badge>
                ) : null}
                <span className="-my-2 ml-auto">
                  <SourceTip source={src} quiet />
                </span>
              </dt>
              <dd className="m-0 row-span-2 flex flex-wrap items-baseline justify-end gap-x-2 gap-y-1 @min-[30rem]:row-span-1 @min-[30rem]:justify-start">
                {r.big ? (
                  <span className="min-w-0 text-right @min-[30rem]:text-left">
                    {qual[r.key] && qual[r.key] !== "exact" ? (
                      <span className="mr-1 text-[0.85rem] font-semibold text-ink-2">
                        {t(`deal.qualifier.${qual[r.key]}`)}
                      </span>
                    ) : null}
                    <span className="whitespace-nowrap">
                      <span className="num text-[1.25rem] @min-[30rem]:text-[clamp(1.05rem,3.4cqi,1.4rem)]">
                        {r.big}
                      </span>
                      {r.unit ? (
                        <span className="ml-1.5 text-[0.85rem] font-bold text-ink-2 @min-[30rem]:ml-1 @min-[30rem]:text-[0.8rem]">
                          {r.unit}
                        </span>
                      ) : null}
                    </span>
                    {r.tol ? (
                      <span className="ml-1 inline-block text-[0.8rem] font-bold whitespace-nowrap text-ink-2">{r.tol}</span>
                    ) : null}
                  </span>
                ) : (
                  <span className="text-[0.95rem] font-semibold text-ink-3">
                    {t("deal.terms.notStated")}
                  </span>
                )}
              </dd>
            </div>
          );
        })}
      </dl>
      </div>

      {groups.map((g) => (
        <section key={g.id} className="mt-5" aria-labelledby={`terms-${g.id}`}>
          <h3
            id={`terms-${g.id}`}
            className="m-0 mb-1 font-display text-[0.8rem] font-bold tracking-[0.04em] text-ink-3 uppercase"
          >
            {t(`deal.terms.group.${g.id}`)}
          </h3>
          <dl className="m-0 @container">
            {g.rows.map((r) => {
              const src = sourceOf(r);
              return (
                <div
                  key={r.key}
                  className="group/row grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 border-b border-line py-2.5 last:border-b-0 @min-[24rem]:grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)_auto] @min-[24rem]:items-baseline @min-[24rem]:gap-x-3 @min-[30rem]:grid-cols-[minmax(0,10rem)_minmax(0,1fr)_auto] @min-[30rem]:gap-x-4"
                >
                  <dt className="col-span-2 flex flex-wrap items-baseline gap-2 text-[0.85rem] text-ink-3 @min-[24rem]:col-span-1 @min-[24rem]:text-[0.9rem]">
                    {r.label}
                    {isAmended(r) ? (
                      <Badge tone="info">{t("deal.terms.amended")}</Badge>
                    ) : null}
                  </dt>
                  <dd className="m-0 min-w-0 font-semibold break-words tabular-nums">
                    {(typeof r.value === "string" ? keepHyphenWords(r.value) : r.value) || (
                      <span className="font-normal text-ink-3">
                        {t("deal.terms.notStated")}
                      </span>
                    )}
                  </dd>
                  <dd className="m-0 self-start justify-self-end">
                    <SourceTip source={src} quiet />
                  </dd>
                </div>
              );
            })}
          </dl>
        </section>
      ))}

      {terms.additionalConditions.length > 0 && (
        <details className="group mt-4 rounded-card border border-line">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-4 py-2 font-display text-[0.85rem] leading-tight font-bold [&::-webkit-details-marker]:hidden">
            <Icon
              name="chevron-down"
              size={16}
              className="flex-none transition-transform group-open:rotate-180"
            />
            <span className="min-w-0 flex-1">{t("deal.terms.conditionsTitle")}</span>
            <span className="grid h-6 min-w-6 flex-none place-items-center rounded-pill bg-bg-2 px-2 font-sans text-[0.75rem] font-bold tabular-nums">
              {terms.additionalConditions.length}
            </span>
          </summary>
          <ul className="m-0 grid gap-2 px-4 pt-1 pb-4 pl-10 text-sm text-ink-2">
            {terms.additionalConditions.map((c) => (
              <li key={c.id} className="break-words">
                {c.text}
                {c.page != null ? (
                  <span className="text-ink-3">
                    {" "}
                    · {t("deal.terms.page", { n: c.page })}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </details>
      )}

      <LcEditModal
        open={editing}
        onClose={() => setEditing(false)}
        dealId={dealId}
        base={lc.terms}
        onSaved={onChanged}
      />
    </Card>
  );
}

/* ───────────── edit modal ───────────── */

const QUALIFIERS: Array<Exclude<Qualifier, null>> = [
  "exact",
  "about",
  "maximum",
  "minimum",
];
const PAYMENTS: PaymentTerms[] = [
  "sight",
  "deferred",
  "acceptance",
  "negotiation",
  "mixed",
  "unknown",
];

interface Form {
  lcNumber: string;
  currency: string;
  amount: string;
  amountQualifier: string;
  goodsDescription: string;
  quantity: string;
  quantityUnit: string;
  quantityQualifier: string;
  unitPrice: string;
  incoterms: string;
  partialShipments: string;
  latestShipmentDate: string;
  presentationPeriodDays: string;
  expiryDate: string;
  expiryPlace: string;
  paymentTerms: string;
}

function toForm(x: LcTerms): Form {
  // numbers read like on the page: «500 000», «5,25» (parseUserNumber takes both back)
  const s = (v: string | number | null | undefined) =>
    v == null
      ? ""
      : typeof v === "number"
        ? String(v)
            .replace(".", ",")
            .replace(/^(-?\d+)/, (i) => i.replace(/\B(?=(\d{3})+(?!\d))/g, " "))
        : String(v);
  return {
    lcNumber: s(x.lcNumber),
    currency: s(x.currency),
    amount: s(x.amount),
    amountQualifier: s(x.amountQualifier),
    goodsDescription: s(x.goodsDescription),
    quantity: s(x.quantity),
    quantityUnit: s(x.quantityUnit),
    quantityQualifier: s(x.quantityQualifier),
    unitPrice: s(x.unitPrice),
    incoterms: s(x.incoterms),
    partialShipments: s(x.partialShipments),
    latestShipmentDate: s(x.latestShipmentDate),
    presentationPeriodDays: s(x.presentationPeriodDays),
    expiryDate: s(x.expiryDate),
    expiryPlace: s(x.expiryPlace),
    paymentTerms: x.paymentTerms ?? "unknown",
  };
}

function LcEditModal({
  open,
  onClose,
  dealId,
  base,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  dealId: string;
  base: LcTerms;
  onSaved: () => void;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const [form, setForm] = useState<Form>(() => toForm(base));
  const [busy, setBusy] = useState(false);
  const [lastOpen, setLastOpen] = useState(open);
  if (open !== lastOpen) {
    setLastOpen(open);
    if (open) setForm(toForm(base));
  }
  useFocusFirstField(open);

  const set = (k: keyof Form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));
  const amount = parseUserNumber(form.amount);
  const quantity = parseUserNumber(form.quantity);
  const unitPrice = parseUserNumber(form.unitPrice);
  const period = parseUserNumber(form.presentationPeriodDays);
  const bad = (n: number | null) => n !== null && (Number.isNaN(n) || n < 0);
  const periodBad =
    bad(period) || (period !== null && !Number.isInteger(period));
  const invalid = bad(amount) || bad(quantity) || bad(unitPrice) || periodBad;

  const save = async () => {
    if (invalid) return;
    setBusy(true);
    const str = (v: string) => (v.trim() ? v.trim() : null);
    const terms: LcTerms = {
      ...base,
      lcNumber: str(form.lcNumber),
      currency: str(form.currency)?.toUpperCase() ?? null,
      amount,
      amountQualifier: (form.amountQualifier || null) as Qualifier,
      goodsDescription: str(form.goodsDescription),
      quantity,
      quantityUnit: str(form.quantityUnit),
      quantityQualifier: (form.quantityQualifier || null) as Qualifier,
      unitPrice,
      incoterms: str(form.incoterms),
      partialShipments: (form.partialShipments ||
        null) as LcTerms["partialShipments"],
      latestShipmentDate: str(form.latestShipmentDate),
      presentationPeriodDays: period,
      expiryDate: str(form.expiryDate),
      expiryPlace: str(form.expiryPlace),
      paymentTerms: (form.paymentTerms || "unknown") as PaymentTerms,
    };
    try {
      await api(`/api/deals/${encodeURIComponent(dealId)}/lc`, {
        method: "PUT",
        body: { terms, confirmed: true },
      });
      toast.success(t("deal.terms.savedToast"));
      onClose();
      onSaved();
    } catch (e) {
      toast.error(t("common.error"), errText(e, ""));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="l"
      title={t("deal.terms.editTitle")}
      footer={
        <>
          <Button onClick={onClose}>{t("btn.cancel")}</Button>
          <Button
            variant="dark"
            icon="check"
            loading={busy}
            disabled={invalid}
            onClick={() => void save()}
          >
            {t("deal.terms.saveConfirm")}
          </Button>
        </>
      }
    >
      <p className="notice mt-0 mb-5">{t("deal.terms.editHint")}</p>
      <form
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label={t("deal.terms.lcNumber")}>
          <Input
            value={form.lcNumber}
            onChange={set("lcNumber")}
            maxLength={100}
          />
        </Field>
        <Field label={t("deal.terms.currency")}>
          <Input
            value={form.currency}
            onChange={set("currency")}
            maxLength={10}
            placeholder="USD"
          />
        </Field>
        <Field
          label={t("deal.terms.amount")}
          error={bad(amount) ? t("deal.terms.badNumber") : undefined}
        >
          <Input
            value={form.amount}
            onChange={set("amount")}
            inputMode="decimal"
          />
        </Field>
        <Field label={t("deal.terms.amountQualifier")}>
          <Select
            value={form.amountQualifier}
            onChange={set("amountQualifier")}
          >
            <option value="">{t("deal.terms.notStated")}</option>
            {QUALIFIERS.map((q) => (
              <option key={q} value={q}>
                {t(`deal.qualifierName.${q}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label={t("deal.terms.goods")}
          className="sm:col-span-2"
          hint={t("deal.terms.goodsHint")}
        >
          <Textarea
            value={form.goodsDescription}
            onChange={set("goodsDescription")}
            maxLength={5000}
          />
        </Field>
        <Field
          label={t("deal.terms.quantity")}
          error={bad(quantity) ? t("deal.terms.badNumber") : undefined}
        >
          <Input
            value={form.quantity}
            onChange={set("quantity")}
            inputMode="decimal"
          />
        </Field>
        <Field label={t("deal.terms.quantityUnit")}>
          <Input
            value={form.quantityUnit}
            onChange={set("quantityUnit")}
            maxLength={20}
            placeholder="PCS"
          />
        </Field>
        <Field label={t("deal.terms.quantityQualifier")}>
          <Select
            value={form.quantityQualifier}
            onChange={set("quantityQualifier")}
          >
            <option value="">{t("deal.terms.notStated")}</option>
            {QUALIFIERS.map((q) => (
              <option key={q} value={q}>
                {t(`deal.qualifierName.${q}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label={t("deal.terms.unitPrice")}
          error={bad(unitPrice) ? t("deal.terms.badNumber") : undefined}
        >
          <Input
            value={form.unitPrice}
            onChange={set("unitPrice")}
            inputMode="decimal"
          />
        </Field>
        <Field label={t("deal.terms.incoterms")}>
          <Input
            value={form.incoterms}
            onChange={set("incoterms")}
            maxLength={200}
          />
        </Field>
        <Field label={t("deal.terms.partial")}>
          <Select
            value={form.partialShipments}
            onChange={set("partialShipments")}
          >
            <option value="">{t("deal.terms.notStated")}</option>
            <option value="allowed">{t("deal.terms.allowed")}</option>
            <option value="prohibited">{t("deal.terms.prohibited")}</option>
          </Select>
        </Field>
        <Field label={t("deal.terms.latestShipment")}>
          <Input
            type="date"
            value={form.latestShipmentDate}
            onChange={set("latestShipmentDate")}
          />
        </Field>
        <Field
          label={t("deal.terms.presentationPeriod")}
          hint={t("deal.terms.presentationHint")}
          error={periodBad ? t("deal.terms.badNumber") : undefined}
        >
          <Input
            value={form.presentationPeriodDays}
            onChange={set("presentationPeriodDays")}
            inputMode="numeric"
            suffix={t("deal.deadlines.days")}
          />
        </Field>
        <Field label={t("deal.terms.expiry")}>
          <Input
            type="date"
            value={form.expiryDate}
            onChange={set("expiryDate")}
          />
        </Field>
        <Field label={t("deal.terms.expiryPlace")}>
          <Input
            value={form.expiryPlace}
            onChange={set("expiryPlace")}
            maxLength={500}
          />
        </Field>
        <Field label={t("deal.terms.payment")}>
          <Select value={form.paymentTerms} onChange={set("paymentTerms")}>
            {PAYMENTS.map((p) => (
              <option key={p} value={p}>
                {t(`deal.pay.${p}`)}
              </option>
            ))}
          </Select>
        </Field>
      </form>
    </Modal>
  );
}
