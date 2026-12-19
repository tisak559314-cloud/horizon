"use client";
/**
 * «ИИ-конструктор документов» for a deal: 1) choose a document → 2) shipment data (LC terms read-only on the side)
 * → 3) preview of the assembled draft with notes, engine pre-check warnings, print and «Добавить в сделку».
 * «Собрать весь комплект»: one shared form → all five drafts built in sequence → «Добавить все в сделку».
 * Backend: GET /api/deals/:id, POST /api/deals/:id/drafts, POST /api/drafts/:id/attach.
 */
import { useCallback, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { api } from "@/lib/api-client";
import { useI18n } from "@/lib/i18n";
import type { DealDetail, DocumentVersion, DraftDocType, DraftDocument, DraftInput, Lang, LcTerms } from "@/lib/types";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Chip, ChipGroup } from "@/components/ui/Chip";
import { DocTypeIcon } from "@/components/ui/DocTypeIcon";
import { EmptyState } from "@/components/ui/EmptyState";
import { Field, Input, Textarea } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { Skeleton, Spinner } from "@/components/ui/Spinner";
import { useToast } from "@/components/ui/Toast";
import { cx, tashkentToday } from "@/components/ui/utils";
import { tashkentParts } from "@/components/shell/format";
import {
  DRAFT_ICON,
  DRAFT_TYPES,
  KIT_SECTIONS,
  REQUIRED_PACKING,
  SECTIONS,
  effectiveWeights,
  emptyForm,
  formFromInput,
  kitInputs,
  lcInvoiceNumber,
  sectionHasError,
  toDraftInput,
  type BuilderForm,
  type BuilderStart,
  type FormErrors,
  type Section as FormSection,
} from "./builder";
import { DateInput } from "./DateInput";
import { DealToolFrame, ToolTitle } from "./DealToolFrame";
import { DraftPaper } from "./DraftPaper";
import { fmtIsoDate, mul, money, num, packagesTotals, parseNum, tidyNote } from "./format";
import { precheckView, type PrecheckItem } from "./precheck";
import { PackagesEditor } from "./PackagesEditor";
import { useDeal } from "./useDeal";

type Step = "choose" | "form" | "preview" | "kit" | "kitRun";

/** The template's closing note (src/lib/ai/drafts.ts) — shown apart from the «what was taken from the LC» list. */
const DRAFT_DISCLAIMER = /^(Это черновик|Bu qoralama|This is a draft)\s*:/i;

type KitState = "wait" | "build" | "done" | "error";
interface KitItem {
  type: DraftDocType;
  state: KitState;
  draft: DraftDocument | null;
  error: string | null;
}
const kitStart = (): KitItem[] => DRAFT_TYPES.map((type) => ({ type, state: "wait", draft: null, error: null }));

/** After a failed submit: bring the first field marked red into view. */
function focusFirstError() {
  if (typeof window === "undefined") return;
  window.requestAnimationFrame(() => {
    const el = document.querySelector<HTMLElement>('[aria-invalid="true"]');
    if (!el) return;
    el.scrollIntoView({ block: "center", behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    el.focus({ preventScroll: true });
  });
}

function scrollTop() {
  if (typeof window === "undefined") return;
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
}

export function DocumentBuilder({ dealId, start }: { dealId: string; start?: BuilderStart | null }) {
  const { t } = useI18n();
  const { data, error, notFound, loading, reload } = useDeal(dealId);
  const dealHref = `/deals/${encodeURIComponent(dealId)}`;

  const frame = (children: ReactNode) => (
    <DealToolFrame dealId={dealId} detail={data} active="builder" className="pb-14">
      {children}
    </DealToolFrame>
  );
  const title = <ToolTitle>{t("tools.builder.title")}</ToolTitle>;

  if (loading) {
    return frame(
      <>
        {title}
        <BuilderSkeleton label={t("common.loading")} />
      </>,
    );
  }
  if (notFound) {
    return (
      <div className="page pb-12 pt-10">
        <EmptyState sticker="document" title={t("tools.dealNotFound")} action={<Button href="/deals" variant="dark">{t("tools.toDeals")}</Button>} />
      </div>
    );
  }
  // a failed background reload (after «Добавить в сделку») keeps the builder and its state on screen
  if (!data) {
    return frame(
      <>
        {title}
        <div className="notice notice-bad flex-wrap items-center justify-between" role="alert">
          <span>{error ?? t("common.error")}</span>
          <Button size="s" icon="refresh" onClick={() => void reload()}>
            {t("btn.retry")}
          </Button>
        </div>
      </>,
    );
  }
  if (!data.effectiveTerms) {
    return frame(
      <>
        {title}
        <Card>
          <EmptyState
            sticker="document"
            title={t("tools.builder.noLc")}
            text={t("tools.builder.noLcText")}
            action={
              <Button href={dealHref} variant="dark" arrow>
                {t("tools.builder.toDeal")}
              </Button>
            }
          />
        </Card>
      </>,
    );
  }
  return frame(
    <Builder
      detail={data}
      terms={data.effectiveTerms}
      dealId={dealId}
      reload={reload}
      initialType={start && start !== "SET" ? start : undefined}
      initialKit={start === "SET"}
    />,
  );
}

/** Step-1-shaped placeholder: stepper, the dark set panel and the list card — nothing jumps when data arrives. */
function BuilderSkeleton({ label }: { label: string }) {
  return (
    <div className="grid gap-10 md:gap-12" role="status" aria-busy="true" aria-label={label}>
      <div className="panel grid gap-5 bg-dark p-6 sm:p-8 md:p-10">
        <Skeleton w={110} h={24} round className="invert" />
        <Skeleton w="min(520px, 90%)" h={40} className="invert" />
        <Skeleton w="min(440px, 80%)" h={16} className="invert" />
        <Skeleton w={260} h={58} round className="invert" />
      </div>
      <div className="grid gap-4">
        <Skeleton w={240} h={28} />
        <div className="grid gap-0 overflow-hidden rounded-card-l border border-line bg-white md:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex items-center gap-4 border-b border-line px-6 py-5">
              <Skeleton w={46} h={46} />
              <div className="grid flex-1 gap-2">
                <Skeleton w="50%" h={16} />
                <Skeleton w="80%" h={12} />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** The builder for a loaded deal with an LC. `initialType` opens step 2 directly; `initialKit` opens the whole-set form. */
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function Builder({
  detail,
  terms,
  dealId,
  reload,
  initialType,
  initialKit,
}: {
  detail: DealDetail;
  terms: LcTerms;
  dealId: string;
  reload: () => Promise<void>;
  initialType?: DraftDocType;
  initialKit?: boolean;
}) {
  const { t, lang } = useI18n();
  const { success, error: toastError } = useToast();
  const dealHref = `/deals/${encodeURIComponent(dealId)}`;
  const seq = useRef(1);
  const newId = useCallback(() => seq.current++, []);

  const [step, setStep] = useState<Step>(initialType ? "form" : initialKit ? "kit" : "choose");
  const [type, setType] = useState<DraftDocType | null>(initialType ?? null);
  const [form, setForm] = useState<BuilderForm>(() => emptyForm(() => 0));
  /**
   * Set by the first «Собрать» that found problems. From then on the errors follow the form as it is edited: a fixed
   * field turns back to normal at once, a new mistake shows at once (no stale red until the next submit).
   */
  const [validated, setValidated] = useState(false);
  const [busy, setBusy] = useState(false);
  /** Server / network error of the last request (field problems are shown from `errors`). */
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [draft, setDraft] = useState<DraftDocument | null>(null);
  const [local, setLocal] = useState<Record<string, DraftDocument>>({});
  const [attaching, setAttaching] = useState(false);
  const [kit, setKit] = useState<KitItem[]>(kitStart);
  const [kitInputsSnap, setKitInputsSnap] = useState<Record<DraftDocType, DraftInput> | null>(null);
  const [kitAttaching, setKitAttaching] = useState(false);
  /** the open preview came from «Собрать весь комплект» → offer the way back to the set */
  const [fromKit, setFromKit] = useState(false);

  const errors: FormErrors = useMemo(() => {
    if (!validated) return {};
    if (step === "kit") return kitInputs(form).errors;
    return type && step === "form" ? toDraftInput(type, form).errors : {};
  }, [validated, step, type, form]);
  const hasErrors = Object.keys(errors).length > 0;
  const barError = hasErrors ? t("tools.b.fixErrors") : submitError;

  const drafts = useMemo(() => {
    const byId = new Map<string, DraftDocument>();
    for (const d of detail.drafts) byId.set(d.id, d);
    for (const d of Object.values(local)) byId.set(d.id, d);
    return [...byId.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [detail.drafts, local]);

  const unit = (terms.quantityUnit ?? "PCS").toUpperCase();
  const cur = terms.currency ?? "";
  /** «замечаний: N» counts only what is in the document itself (the same list as the preview shows first). */
  const warnCount = (d: DraftDocument) => ownWarnings(d, detail.documents, t);
  /** Remarks fixed by changing the form data (not «подпишите распечатку» — that happens on paper). */
  const fixCount = (d: DraftDocument) => fixableWarnings(d, detail.documents, t);

  const choose = (dt: DraftDocType) => {
    setType(dt);
    setForm(emptyForm(newId));
    setValidated(false);
    setSubmitError(null);
    setStep("form");
    scrollTop();
  };

  const openDraft = (d: DraftDocument, viaKit = false) => {
    setFromKit(viaKit);
    setDraft(d);
    setType(d.docType);
    setStep("preview");
    scrollTop();
  };

  const editDraft = () => {
    if (!draft) return;
    setType(draft.docType);
    setForm(formFromInput(draft.input, newId, lang));
    setValidated(false);
    setSubmitError(null);
    setStep("form");
    scrollTop();
  };

  const remember = (d: DraftDocument) => setLocal((m) => ({ ...m, [d.id]: d }));

  const submit = async () => {
    if (!type) return;
    const { input, errors: errs } = toDraftInput(type, form);
    if (Object.keys(errs).length) {
      setValidated(true);
      setSubmitError(null);
      focusFirstError();
      return;
    }
    setBusy(true);
    setSubmitError(null);
    try {
      const res = await api<{ draft: DraftDocument }>(`/api/deals/${encodeURIComponent(dealId)}/drafts`, { method: "POST", body: { docType: type, input } });
      remember(res.draft);
      setDraft(res.draft);
      setStep("preview");
      scrollTop();
    } catch (e) {
      setSubmitError(e instanceof Error ? e.message : t("common.error"));
    } finally {
      setBusy(false);
    }
  };

  const attach = async () => {
    if (!draft) return;
    setAttaching(true);
    try {
      const { document } = await api<{ document: DocumentVersion }>(`/api/drafts/${encodeURIComponent(draft.id)}/attach`, { method: "POST" });
      const upd = { ...draft, attachedDocumentVersionId: document.id };
      setDraft(upd);
      remember(upd);
      // keep the set view in sync, so «Добавить все в сделку» does not attach it a second time
      setKit((xs) => xs.map((x) => (x.draft?.id === upd.id ? { ...x, draft: upd } : x)));
      success(t("tools.b.attached"), t("tools.b.attachedBody", { label: document.label, v: document.version }));
      void reload();
    } catch (e) {
      toastError(t("tools.b.attachError"), e instanceof Error ? e.message : undefined);
    } finally {
      setAttaching(false);
    }
  };

  /* ───────── whole set ───────── */

  const openKit = () => {
    setValidated(false);
    setSubmitError(null);
    setStep("kit");
    scrollTop();
  };

  const buildOne = async (dt: DraftDocType, input: DraftInput) => {
    setKit((xs) => xs.map((x) => (x.type === dt ? { ...x, state: "build", error: null } : x)));
    try {
      const res = await api<{ draft: DraftDocument }>(`/api/deals/${encodeURIComponent(dealId)}/drafts`, { method: "POST", body: { docType: dt, input } });
      remember(res.draft);
      setKit((xs) => xs.map((x) => (x.type === dt ? { ...x, state: "done", draft: res.draft } : x)));
    } catch (e) {
      const msg = e instanceof Error ? e.message : t("common.error");
      setKit((xs) => xs.map((x) => (x.type === dt ? { ...x, state: "error", error: msg } : x)));
    }
  };

  const submitKit = async () => {
    const { inputs, errors: errs } = kitInputs(form);
    if (Object.keys(errs).length) {
      setValidated(true);
      setSubmitError(null);
      focusFirstError();
      return;
    }
    setSubmitError(null);
    setKitInputsSnap(inputs);
    setKit(kitStart());
    setStep("kitRun");
    scrollTop();
    for (const dt of DRAFT_TYPES) await buildOne(dt, inputs[dt]);
  };

  const attachAll = async () => {
    setKitAttaching(true);
    let ok = 0;
    let failed = 0;
    for (const item of kit) {
      const d = item.draft;
      if (item.state !== "done" || !d || d.attachedDocumentVersionId) continue;
      try {
        const { document } = await api<{ document: DocumentVersion }>(`/api/drafts/${encodeURIComponent(d.id)}/attach`, { method: "POST" });
        const upd = { ...d, attachedDocumentVersionId: document.id };
        remember(upd);
        setKit((xs) => xs.map((x) => (x.type === item.type ? { ...x, draft: upd } : x)));
        ok++;
      } catch {
        failed++;
      }
    }
    setKitAttaching(false);
    if (ok) success(t("tools.kit.attachedAll"), t("tools.kit.attachedAllBody", { n: ok }));
    if (failed) toastError(t("tools.b.attachError"), t("tools.kit.attachFailed", { n: failed }));
    void reload();
  };

  const stepIdx = step === "choose" ? 0 : step === "form" || step === "kit" ? 1 : 2;

  return (
    <div>
      <ToolTitle meta={<Stepper idx={stepIdx} />}>{t("tools.builder.title")}</ToolTitle>

      {step === "choose" ? (
        <div className="grid gap-10 md:gap-12">
          <KitHero onStart={openKit} />
          <SingleDocList onChoose={choose} />
          <DraftList drafts={drafts} warnCount={warnCount} onOpen={(d) => openDraft(d)} dealHref={dealHref} />
        </div>
      ) : null}

      {step === "form" && type ? (
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
          <LcPanel terms={terms} unit={unit} variant="inline" />
          <Card className="grid min-w-0 gap-8" aria-labelledby="b-form-h">
            <FormHead
              icon={<DocTypeIcon docType={DRAFT_ICON[type]} boxed size={22} />}
              title={t(`tools.b.type.${type}`)}
              titleId="b-form-h"
              hint={t(`tools.b.typeDesc.${type}`)}
              back={t("tools.b.otherDoc")}
              onBack={() => setStep("choose")}
            />
            <FormSections sections={SECTIONS[type]} type={type} form={form} setForm={setForm} errors={errors} terms={terms} detail={detail} drafts={drafts} newId={newId} unit={unit} cur={cur} />
            <SubmitBar error={barError}>
              <Button variant="dark" size="l" icon="sparkle" loading={busy} onClick={() => void submit()} className="max-sm:w-full">
                {t("tools.b.build")}
              </Button>
              {busy ? (
                <span role="status" className="text-sm font-semibold text-ink-2">
                  {t("tools.b.building")}
                </span>
              ) : (
                <span className="text-sm text-ink-3 max-sm:hidden">{t("tools.b.buildHint")}</span>
              )}
            </SubmitBar>
          </Card>
          <LcPanel terms={terms} unit={unit} variant="aside" />
        </div>
      ) : null}

      {step === "kit" ? (
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
          <LcPanel terms={terms} unit={unit} variant="inline" />
          <Card className="grid min-w-0 gap-8" aria-labelledby="b-kit-h">
            <FormHead
              icon={
                <span className="ico-tile" aria-hidden="true">
                  <Icon name="files" size={22} />
                </span>
              }
              title={t("tools.kit.formTitle")}
              titleId="b-kit-h"
              hint={t("tools.kit.formHint")}
              back={t("tools.b.backToList")}
              onBack={() => setStep("choose")}
            />
            <FormSections sections={KIT_SECTIONS} type="INVOICE" form={form} setForm={setForm} errors={errors} terms={terms} detail={detail} drafts={drafts} newId={newId} unit={unit} cur={cur} />
            <SubmitBar error={barError}>
              <Button variant="dark" size="l" icon="sparkle" onClick={() => void submitKit()} className="max-sm:w-full">
                {t("tools.kit.build")}
              </Button>
              <span className="text-sm text-ink-3 max-sm:hidden">{t("tools.kit.buildHint")}</span>
            </SubmitBar>
          </Card>
          <LcPanel terms={terms} unit={unit} variant="aside" />
        </div>
      ) : null}

      {step === "kitRun" ? (
        <KitRun
          items={kit}
          warnCount={warnCount}
          fixCount={fixCount}
          dealHref={dealHref}
          attaching={kitAttaching}
          onAttachAll={() => void attachAll()}
          onRetry={(dt) => (kitInputsSnap ? void buildOne(dt, kitInputsSnap[dt]) : undefined)}
          onOpen={(d) => openDraft(d, true)}
          onEdit={() => {
            setStep("kit");
            scrollTop();
          }}
        />
      ) : null}

      {step === "preview" && draft ? (
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
          <div className="min-w-0">
            <DraftPaper draft={draft} />
          </div>
          {/* phones: the action card comes first, then the paper, then the checks (aside dissolves into the grid) */}
          <aside className="grid gap-4 max-xl:contents xl:sticky xl:top-[calc(var(--nav-h)+84px)]" aria-label={t("tools.b.side")}>
            <Card className="grid gap-4 max-xl:order-first">
              <div className="flex min-w-0 items-center gap-3">
                <DocTypeIcon docType={DRAFT_ICON[draft.docType]} boxed size={20} className="ico-tile-s" />
                <div className="grid min-w-0 gap-1">
                  <span className="h4 break-words">
                    {t(`tools.b.type.${draft.docType}`)}
                    {draft.number ? (
                      <>
                        {" "}
                        <span className="whitespace-nowrap text-ink-3">· {draft.number}</span>
                      </>
                    ) : null}
                  </span>
                  <span className="flex flex-wrap gap-1.5">
                    {draft.attachedDocumentVersionId ? <Badge tone="ok">{t("tools.b.inDeal")}</Badge> : <Badge>{t("tools.b.draft")}</Badge>}
                    {draft.generatedBy === "ai" ? <Badge tone="info">{t("tools.b.byAi")}</Badge> : null}
                    {warnCount(draft) ? <Badge tone="warn">{t("tools.b.warningsN", { n: warnCount(draft) })}</Badge> : null}
                  </span>
                </div>
              </div>
              {/* one black action: with remarks the data are fixed first, a clean draft goes into the deal */}
              {draft.attachedDocumentVersionId ? (
                <div className="grid gap-2">
                  <Button href={`${dealHref}?tab=documents`} variant="dark" arrow block>
                    {t("tools.b.openDocs")}
                  </Button>
                  <Button href={`${dealHref}/builder/${encodeURIComponent(draft.id)}`} variant="white" icon="print" block>
                    {t("tools.b.print")}
                  </Button>
                  <Button variant="ghost" icon="edit" block onClick={editDraft}>
                    {t("tools.b.edit")}
                  </Button>
                </div>
              ) : fixCount(draft) ? (
                <div className="grid gap-2">
                  <Button variant="dark" icon="edit" block onClick={editDraft}>
                    {t("tools.b.edit")}
                  </Button>
                  <Button variant="white" icon="plus" block loading={attaching} onClick={() => void attach()}>
                    {t("tools.b.attach")}
                  </Button>
                  <Button href={`${dealHref}/builder/${encodeURIComponent(draft.id)}`} variant="ghost" icon="print" block>
                    {t("tools.b.print")}
                  </Button>
                </div>
              ) : (
                <div className="grid gap-2">
                  <Button variant="dark" icon="plus" block loading={attaching} onClick={() => void attach()}>
                    {t("tools.b.attach")}
                  </Button>
                  <Button href={`${dealHref}/builder/${encodeURIComponent(draft.id)}`} variant="white" icon="print" block>
                    {t("tools.b.print")}
                  </Button>
                  <Button variant="ghost" icon="edit" block onClick={editDraft}>
                    {t("tools.b.edit")}
                  </Button>
                </div>
              )}
              <p className="m-0 text-sm text-ink-3">
                {draft.attachedDocumentVersionId ? t("tools.b.attachedHint") : fixCount(draft) ? t("tools.b.attachWarnHint") : t("tools.b.attachHint")}
              </p>
            </Card>

            <Precheck draft={draft} documents={detail.documents} />

            {draft.notes.length ? (
              <Card className="grid gap-3" aria-labelledby="b-notes-h">
                <h3 id="b-notes-h" className="h4">
                  {t("tools.b.notes")}
                </h3>
                <ul className="m-0 grid list-none gap-0 p-0 text-sm leading-5 text-ink-2">
                  {draft.notes
                    .filter((n) => !DRAFT_DISCLAIMER.test(n))
                    .map((n, i) => (
                      <li key={i} className="grid grid-cols-[20px_minmax(0,1fr)] gap-2.5 border-b border-line py-2.5 first:pt-0 last:border-b-0 last:pb-0">
                        <Icon name="check" size={16} className="mt-0.5 text-ink-3" />
                        <span className="min-w-0 [overflow-wrap:anywhere]">{tidyNote(n)}</span>
                      </li>
                    ))}
                </ul>
                {draft.notes.some((n) => DRAFT_DISCLAIMER.test(n)) ? (
                  <p className="m-0 grid grid-cols-[20px_minmax(0,1fr)] gap-2.5 rounded-[12px] bg-bg-2 px-3 py-2.5 text-sm leading-5 text-ink-2">
                    <Icon name="info" size={16} className="mt-0.5 text-ink-3" />
                    <span>{draft.notes.find((n) => DRAFT_DISCLAIMER.test(n))}</span>
                  </p>
                ) : null}
              </Card>
            ) : null}

            {fromKit ? (
              <Button
                variant="ghost"
                icon="arrow-left"
                onClick={() => {
                  setStep("kitRun");
                  scrollTop();
                }}
              >
                {t("tools.kit.backToSet")}
              </Button>
            ) : null}
          </aside>
        </div>
      ) : null}
    </div>
  );
}

/* ───────────────────────── pre-check ───────────────────────── */

/**
 * Engine pre-check of the draft in user words: what to fix in this document first; problems that sit in other
 * documents of the deal (they show up because this draft is compared with them) are folded below.
 */
function Precheck({ draft, documents }: { draft: DraftDocument; documents: DealDetail["documents"] }) {
  const { t } = useI18n();
  const view = useMemo(() => precheckView(draft, documents, t), [draft, documents, t]);
  const list = (items: PrecheckItem[]) => (
    <ul className="m-0 grid list-none gap-2 p-0">
      {items.map((w, i) => (
        <li key={i} className={cx("notice text-sm", w.tone === "bad" ? "notice-bad" : "notice-warn")}>
          <Icon name="alert" size={18} />
          <span>{w.text}</span>
        </li>
      ))}
    </ul>
  );
  return (
    <Card className="grid gap-3" aria-labelledby="b-warn-h">
      <h3 id="b-warn-h" className="h4">
        {t("tools.b.precheck")}
      </h3>
      <div className="grid gap-2">
        <p className="m-0 text-xs font-semibold uppercase tracking-wide text-ink-3">{t("tools.pc.own")}</p>
        {view.own.length ? (
          list(view.own)
        ) : (
          <p className="notice notice-ok m-0 text-sm">
            <Icon name="check" size={18} />
            <span>{t("tools.b.precheckOk")}</span>
          </p>
        )}
      </div>
      {view.other.length ? (
        <details className="group rounded-field border border-line">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-3 py-2 text-sm font-semibold [&::-webkit-details-marker]:hidden">
            <span>{t("tools.pc.other", { n: view.other.length })}</span>
            <Icon name="chevron-down" size={18} className="shrink-0 transition-transform duration-300 group-open:rotate-180" />
          </summary>
          <div className="grid gap-2 px-3 pb-3">
            <p className="m-0 text-sm text-ink-3">{t("tools.pc.otherHint")}</p>
            {list(view.other)}
          </div>
        </details>
      ) : null}
      <p className="m-0 text-xs text-ink-3">{t("tools.b.precheckNote")}</p>
    </Card>
  );
}

const ownWarnings = (d: DraftDocument, docs: DealDetail["documents"], t: (k: string, v?: Record<string, string | number>) => string) => precheckView(d, docs, t).own.length;
const fixableWarnings = (d: DraftDocument, docs: DealDetail["documents"], t: (k: string, v?: Record<string, string | number>) => string) =>
  precheckView(d, docs, t).own.filter((x) => x.text !== t("tools.pc.sign")).length;

/* ───────────────────────── form ───────────────────────── */

/** Form card head: icon, title, one line of what this document is, way back. */
function FormHead({ icon, title, titleId, hint, back, onBack }: { icon: ReactNode; title: string; titleId: string; hint: string; back: string; onBack: () => void }) {
  return (
    <div className="grid gap-4">
      <button type="button" onClick={onBack} className="-ml-1 inline-flex min-h-10 w-fit items-center gap-1.5 rounded-full px-1 text-sm font-semibold text-ink-3 hover:text-ink focus-visible:outline-3 focus-visible:outline-blue">
        <Icon name="arrow-left" size={18} />
        {back}
      </button>
      <div className="flex min-w-0 items-start gap-4">
        {icon}
        <div className="grid min-w-0 gap-1">
          <h2 id={titleId} className="h3">
            {title}
          </h2>
          <p className="m-0 text-sm text-ink-3">{hint}</p>
        </div>
      </div>
    </div>
  );
}

/**
 * The action row at the end of the form. It sticks to the bottom of the screen while the form is long
 * (above the phone tab bar), so «Собрать» is always one tap away; at rest it closes the card.
 */
function SubmitBar({ error, children }: { error: string | null; children: ReactNode }) {
  return (
    <div className="sticky bottom-0 z-20 max-sm:bottom-[calc(80px+env(safe-area-inset-bottom))] -mx-5 -mb-5 grid gap-3 rounded-b-card-l border-t border-line bg-white px-5 py-4 md:-mx-7 md:-mb-7 md:px-7 md:py-5">
      {error ? (
        <div className="notice notice-bad" role="alert">
          <Icon name="alert" size={18} />
          <span>{error}</span>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">{children}</div>
    </div>
  );
}

/** One numbered block of the form. The number turns lime once the block has an answer. */
function Section({ n, done, title, hint, children }: { n?: number; done?: boolean; title: string; hint?: string; children: ReactNode }) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className="grid min-w-0 gap-4 border-t border-line pt-7 first:border-t-0 first:pt-0">
      <div className="flex items-start gap-3">
        {n !== undefined ? (
          <span
            className={cx(
              "mt-[-2px] grid h-7 w-7 shrink-0 place-items-center rounded-full border-[1.5px] font-display text-[0.75rem] font-bold tabular-nums transition-colors duration-300",
              done ? "border-ink bg-lime text-ink" : "border-ink/20 bg-white text-ink-3",
            )}
            aria-hidden="true"
          >
            {done ? <Icon name="check" size={14} /> : n}
          </span>
        ) : null}
        <div className="grid min-w-0 gap-1">
          <h3 id={id} className="h4">
            {title}
          </h3>
          {hint ? <p className="m-0 text-sm text-ink-3">{hint}</p> : null}
        </div>
      </div>
      {children}
    </div>
  );
}

function FormSections({
  sections,
  type,
  form,
  setForm,
  errors,
  terms,
  detail,
  drafts,
  newId,
  unit,
  cur,
}: {
  sections: FormSection[];
  type: DraftDocType;
  form: BuilderForm;
  setForm: (f: BuilderForm | ((f: BuilderForm) => BuilderForm)) => void;
  errors: FormErrors;
  terms: LcTerms;
  detail: DealDetail;
  drafts: DraftDocument[];
  newId: () => number;
  unit: string;
  cur: string;
}) {
  const { t, lang } = useI18n();
  const sec = new Set(sections);
  const kitMode = sec.has("kitIds");
  const set = <K extends keyof BuilderForm>(k: K, v: BuilderForm[K]) => setForm((f) => ({ ...f, [k]: v }));
  const err = (k: string) => (errors[k] ? t(`tools.b.err.${errors[k]}`) : undefined);

  // ready-made values from real data: invoice numbers already in the deal
  const invoiceRefs = useMemo(() => {
    const xs = [
      ...detail.documents.filter((d) => d.docType === "INVOICE" && !d.superseded).map((d) => d.label),
      ...drafts.filter((d) => d.docType === "INVOICE" && d.number).map((d) => d.number as string),
    ];
    return [...new Set(xs.filter(Boolean))].slice(0, 4);
  }, [detail.documents, drafts]);

  const totals = packagesTotals(form.packages);
  // whole set: the packing list's needs apply; one document: its own
  const need = kitMode ? REQUIRED_PACKING.PACKING_LIST : REQUIRED_PACKING[type];
  const w = effectiveWeights(form, totals.net, totals.gross);
  const q = parseNum(form.quantity);
  const p = parseNum(form.unitPrice);
  const amount = q !== null && p !== null ? mul(q, p) : null;
  const lsd = terms.latestShipmentDate;
  const lateShipment = !!(form.shipmentDate && lsd && form.shipmentDate > lsd);
  const rowErrors = Object.keys(errors).filter((k) => k.startsWith("packages.") && k !== "packages");
  // quantity by packing rows — offered as a chip in the whole-set form, never filled in silently
  const packQty = kitMode && sec.has("packages") && totals.complete > 0 && totals.incomplete === 0 ? totals.quantity : null;
  const n = (x: FormSection) => sections.indexOf(x) + 1;
  /** «done» (lime check) only when the block has an answer and none of its fields is red. */
  const ok = (x: FormSection, answered: boolean) => answered && !sectionHasError(x, errors);
  // the invoice number the LC quotes (e.g. the certificate must indicate it) — a «Как в LC» chip, never pre-filled
  const lcInvoice = lcInvoiceNumber(terms);
  const invoiceChip = (value: string, onPick: () => void) =>
    lcInvoice ? (
      <Chip selected={value.trim().toUpperCase() === lcInvoice} onClick={onPick}>
        {t("tools.b.asInLc", { v: lcInvoice })}
      </Chip>
    ) : null;

  return (
    <div className="grid min-w-0 gap-8">
      {sec.has("ids") ? (
        <Section n={n("ids")} done={ok("ids", !!(form.docNumber.trim() || ISO_DATE.test(form.docDate)))} title={t("tools.b.s.ids")}>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid content-start gap-2">
              <Field label={t(type === "COVER_LETTER" ? "tools.b.letterNumber" : "tools.b.docNumber")} aside={t("common.optional")}>
                <Input autoComplete="off" placeholder={t(`tools.b.numberPh.${type}`)} value={form.docNumber} onChange={(e) => set("docNumber", e.target.value)} />
              </Field>
              {type === "INVOICE" && lcInvoice ? <ChipGroup label={t("tools.b.docNumber")}>{invoiceChip(form.docNumber, () => set("docNumber", lcInvoice))}</ChipGroup> : null}
            </div>
            <div className="grid content-start gap-2">
              <Field label={t("tools.b.docDate")} aside={t("common.optional")} error={err("docDate")}>
                <DateInput placeholder={t("tools.b.datePh")} pickLabel={t("tools.b.datePick")} value={form.docDate} onChange={(v) => set("docDate", v)} />
              </Field>
              <ChipGroup label={t("tools.b.docDate")}>
                <Chip selected={form.docDate === tashkentToday()} onClick={() => set("docDate", tashkentToday())}>
                  {t("common.today")}
                </Chip>
              </ChipGroup>
            </div>
          </div>
        </Section>
      ) : null}

      {sec.has("kitIds") ? (
        <Section n={n("kitIds")} done={ok("kitIds", !!(form.invoiceNumber.trim() || ISO_DATE.test(form.docDate)))} title={t("tools.b.s.ids")}>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid content-start gap-2">
              <Field label={t("tools.kit.invoiceNo")} aside={t("common.optional")} hint={t("tools.kit.invoiceNoHint")}>
                <Input autoComplete="off" placeholder={t("tools.b.numberPh.INVOICE")} value={form.invoiceNumber} onChange={(e) => set("invoiceNumber", e.target.value)} />
              </Field>
              {invoiceRefs.length || lcInvoice ? (
                <ChipGroup label={t("tools.kit.invoiceNo")}>
                  {invoiceChip(form.invoiceNumber, () => set("invoiceNumber", lcInvoice ?? ""))}
                  {invoiceRefs.filter((r) => r.toUpperCase() !== lcInvoice).map((r) => (
                    <Chip key={r} selected={form.invoiceNumber === r} onClick={() => set("invoiceNumber", r)}>
                      {r}
                    </Chip>
                  ))}
                </ChipGroup>
              ) : null}
            </div>
            <div className="grid content-start gap-2">
              <Field label={t("tools.kit.docsDate")} aside={t("common.optional")} error={err("docDate")}>
                <DateInput placeholder={t("tools.b.datePh")} pickLabel={t("tools.b.datePick")} value={form.docDate} onChange={(v) => set("docDate", v)} />
              </Field>
              <ChipGroup label={t("tools.kit.docsDate")}>
                <Chip selected={form.docDate === tashkentToday()} onClick={() => set("docDate", tashkentToday())}>
                  {t("common.today")}
                </Chip>
              </ChipGroup>
            </div>
          </div>
        </Section>
      ) : null}

      {sec.has("invoiceRef") ? (
        <Section n={n("invoiceRef")} done={ok("invoiceRef", !!form.invoiceNumber.trim())} title={t("tools.b.s.invoiceRef")}>
          <div className="grid content-start gap-2">
            <Field label={t("tools.b.invoiceNumber")} hint={t("tools.b.invoiceNumberHint")}>
              <Input autoComplete="off" placeholder={t("tools.b.invoiceNumberPh")} value={form.invoiceNumber} onChange={(e) => set("invoiceNumber", e.target.value)} />
            </Field>
            {invoiceRefs.length || lcInvoice ? (
              <ChipGroup label={t("tools.b.invoiceNumber")}>
                {invoiceChip(form.invoiceNumber, () => set("invoiceNumber", lcInvoice ?? ""))}
                {invoiceRefs.filter((r) => r.toUpperCase() !== lcInvoice).map((r) => (
                  <Chip key={r} selected={form.invoiceNumber === r} onClick={() => set("invoiceNumber", r)}>
                    {r}
                  </Chip>
                ))}
              </ChipGroup>
            ) : null}
          </div>
        </Section>
      ) : null}

      {sec.has("qtyPrice") ? (
        <Section n={n("qtyPrice")} done={ok("qtyPrice", amount !== null && q !== null && q > 0 && p !== null && p > 0)} title={t("tools.b.s.qtyPrice")} hint={type === "COVER_LETTER" && !kitMode ? t("tools.b.qtyPriceHintLetter") : undefined}>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid content-start gap-2">
              <Field label={t("tools.b.quantity")} aside={type === "INVOICE" || kitMode ? undefined : t("common.optional")} error={err("quantity")}>
                <Input inputMode="decimal" autoComplete="off" placeholder={t("tools.b.quantityPh")} suffix={unit} value={form.quantity} onChange={(e) => set("quantity", e.target.value)} />
              </Field>
              {terms.quantity !== null || packQty !== null ? (
                <ChipGroup label={t("tools.b.quantity")}>
                  {terms.quantity !== null ? (
                    <Chip selected={q === terms.quantity} onClick={() => set("quantity", num(terms.quantity, lang))}>
                      {t("tools.b.asInLc", { v: `${num(terms.quantity, lang)} ${unit}` })}
                    </Chip>
                  ) : null}
                  {packQty !== null && packQty !== terms.quantity ? (
                    <Chip selected={q === packQty} onClick={() => set("quantity", num(packQty, lang))}>
                      {t("tools.kit.fromPacking", { v: `${num(packQty, lang)} ${unit}` })}
                    </Chip>
                  ) : null}
                </ChipGroup>
              ) : null}
            </div>
            <div className="grid content-start gap-2">
              <Field label={t("tools.b.unitPrice")} aside={type === "INVOICE" || kitMode ? undefined : t("common.optional")} error={err("unitPrice")}>
                <Input inputMode="decimal" autoComplete="off" placeholder={t("tools.b.unitPricePh")} suffix={cur || undefined} value={form.unitPrice} onChange={(e) => set("unitPrice", e.target.value)} />
              </Field>
              {terms.unitPrice !== null ? (
                <ChipGroup label={t("tools.b.unitPrice")}>
                  <Chip selected={p === terms.unitPrice} onClick={() => set("unitPrice", num(terms.unitPrice, lang, 2))}>
                    {t("tools.b.asInLc", { v: money(terms.unitPrice, cur, lang, { digits: 2 }) })}
                  </Chip>
                </ChipGroup>
              ) : null}
            </div>
          </div>
          <div className={cx("grid gap-2 rounded-card border-[1.5px] p-4", amount === null ? "border-dashed border-ink/25 bg-transparent" : "border-ink bg-white")} aria-live="polite">
            {amount === null ? (
              <p className="m-0 text-sm text-ink-3">{t("tools.b.amountEmpty")}</p>
            ) : (
              <>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-semibold tabular-nums">
                    {num(q, lang)} × {num(p, lang, 2)} =
                  </span>
                  <span className="num text-xl">{money(amount, cur, lang, { digits: 2 })}</span>
                </div>
                {terms.amount !== null ? (
                  amount === terms.amount ? (
                    <p className="m-0 flex items-center gap-2 rounded-field bg-mint-soft px-3 py-2 text-sm font-semibold text-mint-ink">
                      <Icon name="check" size={16} />
                      {t("tools.b.amountEqual", { v: money(terms.amount, cur, lang) })}
                    </p>
                  ) : amount > terms.amount ? (
                    <p className="m-0 flex items-start gap-2 rounded-field bg-red-soft px-3 py-2 text-sm font-semibold text-red-ink">
                      <Icon name="alert" size={16} />
                      {t("tools.b.amountMore", { d: money(mul(amount - terms.amount, 1), cur, lang), v: money(terms.amount, cur, lang) })}
                    </p>
                  ) : (
                    <p className="m-0 flex items-start gap-2 rounded-field bg-amber-soft px-3 py-2 text-sm font-semibold text-amber-ink">
                      <Icon name="info" size={16} />
                      {t("tools.b.amountLess", { d: money(mul(terms.amount - amount, 1), cur, lang), v: money(terms.amount, cur, lang) })}
                    </p>
                  )
                ) : null}
              </>
            )}
          </div>
        </Section>
      ) : null}

      {sec.has("packages") ? (
        <Section n={n("packages")} done={ok("packages", totals.complete > 0 && totals.incomplete === 0)} title={t("tools.b.s.packages")} hint={t("tools.b.packagesHint")}>
          <PackagesEditor
            rows={form.packages}
            onChange={(rows) => set("packages", rows)}
            newId={newId}
            lcQuantity={terms.quantity}
            lcQualifier={terms.quantityQualifier}
            lcTolerancePct={terms.quantityTolerancePct}
            unit={unit}
            missing={errors.packages === "rowsRequired"}
          />
          {errors.packages === "rowsRequired" ? (
            <p className="field-error m-0" role="alert">
              {t("tools.b.err.rowsRequired")}
            </p>
          ) : null}
          {rowErrors.length ? (
            <p className="field-error m-0" role="alert">
              {t("tools.b.err.rows", { rows: rowErrors.map((k) => Number(k.split(".")[1]) + 1).join(", ") })}
            </p>
          ) : null}
        </Section>
      ) : null}

      {sec.has("weights") ? (
        <Section n={n("weights")} done={ok("weights", w.net !== null || w.gross !== null)} title={t("tools.b.s.weights")} hint={totals.net !== null || totals.gross !== null ? t("tools.b.weightsFromRows") : undefined}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("tools.b.net")} aside={need?.net ? undefined : t("common.optional")} error={err("netWeightKg")} hint={totals.net !== null ? t("tools.b.byRows", { v: num(totals.net, lang) }) : undefined}>
              <Input inputMode="decimal" autoComplete="off" placeholder={t("tools.b.netPh")} suffix={t("tools.unit.kg")} value={form.netWeightKg} onChange={(e) => set("netWeightKg", e.target.value)} />
            </Field>
            <Field label={t("tools.b.gross")} aside={need?.gross ? undefined : t("common.optional")} error={err("grossWeightKg")} hint={totals.gross !== null ? t("tools.b.byRows", { v: num(totals.gross, lang) }) : undefined}>
              <Input inputMode="decimal" autoComplete="off" placeholder={t("tools.b.grossPh")} suffix={t("tools.unit.kg")} value={form.grossWeightKg} onChange={(e) => set("grossWeightKg", e.target.value)} />
            </Field>
          </div>
          {w.net !== null && w.gross !== null && w.net > w.gross ? (
            <div className="notice notice-bad" role="alert">
              <Icon name="alert" size={18} />
              <span>{t("tools.b.netOverGross", { net: num(w.net, lang), gross: num(w.gross, lang) })}</span>
            </div>
          ) : null}
        </Section>
      ) : null}

      {sec.has("transport") ? (
        <Section n={n("transport")} done={ok("transport", !!(ISO_DATE.test(form.shipmentDate) || form.vehicleNumber.trim() || form.carrierName.trim()))} title={t("tools.b.s.transport")}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("tools.b.shipmentDate")} aside={t("common.optional")} error={err("shipmentDate")} hint={lsd ? t("tools.b.shipmentHint", { d: fmtIsoDate(lsd) }) : undefined}>
              <DateInput placeholder={t("tools.b.datePh")} pickLabel={t("tools.b.datePick")} value={form.shipmentDate} onChange={(v) => set("shipmentDate", v)} />
            </Field>
            <Field label={t("tools.b.vehicle")} aside={t("common.optional")}>
              <Input autoComplete="off" placeholder={t("tools.b.vehiclePh")} value={form.vehicleNumber} onChange={(e) => set("vehicleNumber", e.target.value)} />
            </Field>
            <Field label={t("tools.b.carrier")} aside={t("common.optional")} className="sm:col-span-2">
              <Input autoComplete="off" placeholder={t("tools.b.carrierPh")} value={form.carrierName} onChange={(e) => set("carrierName", e.target.value)} />
            </Field>
          </div>
          {lateShipment && lsd ? (
            <div className="notice notice-bad" role="alert">
              <Icon name="alert" size={18} />
              <span>{t("tools.b.lateShipment", { d: fmtIsoDate(lsd) })}</span>
            </div>
          ) : null}
        </Section>
      ) : null}

      {sec.has("marks") ? (
        <Section n={n("marks")} done={!!form.marks.trim()} title={t("tools.b.s.marks")}>
          <Field label={t("tools.b.marks")} aside={t("common.optional")}>
            <Textarea rows={2} className="min-h-[80px]" placeholder={t("tools.b.marksPh")} value={form.marks} onChange={(e) => set("marks", e.target.value)} />
          </Field>
        </Section>
      ) : null}

      {sec.has("notes") ? (
        <Section n={n("notes")} done={!!form.notes.trim()} title={t("tools.b.notesField")} hint={t("tools.b.notesHint")}>
          <Field label={t("tools.b.notesLabel")} aside={t("common.optional")}>
            <Textarea rows={3} placeholder={t("tools.b.notesPh")} value={form.notes} onChange={(e) => set("notes", e.target.value)} />
          </Field>
        </Section>
      ) : null}
    </div>
  );
}

/* ───────────────────────── LC side panel ───────────────────────── */

/**
 * LC terms next to the form (read-only, «без изменений»). On wide screens a sticky side card; below 1280 px a
 * collapsed summary above the form (quantity · amount · last shipment day), so the numbers are at hand while typing.
 */
function LcPanel({ terms, unit, variant }: { terms: LcTerms; unit: string; variant: "aside" | "inline" }) {
  const { t, lang } = useI18n();
  const cur = terms.currency ?? "";
  const party = (p: LcTerms["beneficiary"]) => [p.name, p.address].filter(Boolean).join("\n") || null;
  const qtyMain = terms.quantity !== null ? `${num(terms.quantity, lang)} ${unit}` : null;
  const qtyNote = [
    terms.quantityQualifier && terms.quantityQualifier !== "exact" ? t(`tools.lc.q.${terms.quantityQualifier}`) : null,
    terms.quantityTolerancePct ? `+${terms.quantityTolerancePct.plus}% / −${terms.quantityTolerancePct.minus}%` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const keys: Array<[string, string | null, string | null]> = [
    [t("tools.lc.quantity"), qtyMain, qtyNote || null],
    [t("tools.lc.unitPrice"), terms.unitPrice !== null ? money(terms.unitPrice, cur, lang) : null, null],
    [t("tools.lc.amount"), terms.amount !== null ? money(terms.amount, cur, lang) : null, null],
    [t("tools.lc.latestShipment"), terms.latestShipmentDate ? fmtIsoDate(terms.latestShipmentDate) : null, null],
  ];
  const rows: Array<[string, string | null]> = [
    [t("tools.lc.seller"), party(terms.beneficiary)],
    [t("tools.lc.buyer"), party(terms.applicant)],
    [t("tools.lc.number"), terms.lcNumber],
    [t("tools.lc.incoterms"), terms.incoterms],
  ];
  const body = (
    <>
      <div className="grid gap-1.5">
        <span className="text-xs font-semibold uppercase tracking-wide text-ink-3">{t("tools.lc.goods")}</span>
        <blockquote className="m-0 whitespace-pre-line break-words rounded-field border-l-4 border-ink bg-white px-3 py-2.5 text-sm font-semibold">
          {terms.goodsDescription ?? t("tools.lc.none")}
        </blockquote>
      </div>
      <dl className="m-0 grid grid-cols-2 gap-2">
        {keys.map(([k, v, note]) => (
          <div key={k} className="grid min-w-0 content-start gap-1 rounded-field bg-white px-3 py-2.5">
            <dt className="text-xs font-semibold text-ink-3">{k}</dt>
            <dd className={cx("m-0 break-words", v ? "text-[1.02rem]" : "text-sm font-semibold text-ink-3")}>{v ? <AmountText value={v} /> : t("tools.lc.none")}</dd>
            {note ? <dd className="m-0 text-xs font-semibold text-ink-3">{note}</dd> : null}
          </div>
        ))}
      </dl>
      <dl className="m-0 grid gap-0">
        {rows.map(([k, v]) => (
          <div key={k} className="grid gap-0.5 border-b border-line py-2.5 first:pt-0 last:border-b-0 last:pb-0">
            <dt className="text-xs font-semibold uppercase tracking-wide text-ink-3">{k}</dt>
            <dd className={cx("m-0 whitespace-pre-line break-words text-sm font-semibold", !v && "text-ink-3")}>{v ?? t("tools.lc.none")}</dd>
          </div>
        ))}
      </dl>
      <p className="m-0 text-xs text-ink-3">{t("tools.lc.note")}</p>
    </>
  );

  if (variant === "inline") {
    const line = [qtyMain, terms.amount !== null ? money(terms.amount, cur, lang) : null, terms.latestShipmentDate ? `≤\u00a0${fmtIsoDate(terms.latestShipmentDate)}` : null].filter(Boolean).join(" · ");
    return (
      <details className="group card card-soft card-s xl:hidden">
        <summary className="-m-1 flex min-h-11 cursor-pointer list-none items-center gap-3 rounded-field p-1 [&::-webkit-details-marker]:hidden">
          <span className="grid min-w-0 flex-1 gap-0.5">
            <span className="flex flex-wrap items-center gap-2">
              <span className="h4">{t("tools.lc.title")}</span>
              <Badge tone="lime">{t("tools.lc.readonly")}</Badge>
            </span>
            {line ? <span className="text-sm font-semibold text-ink-2 tabular-nums">{line}</span> : null}
          </span>
          <Icon name="chevron-down" size={20} className="shrink-0 transition-transform duration-300 group-open:rotate-180" />
        </summary>
        <div className="mt-4 grid gap-4">{body}</div>
      </details>
    );
  }
  return (
    <aside
      className="hidden xl:sticky xl:top-[calc(var(--nav-h)+84px)] xl:block xl:max-h-[calc(100dvh-var(--nav-h)-96px)] xl:overflow-y-auto xl:overscroll-contain xl:rounded-card-l"
      aria-labelledby="lc-side-h"
    >
      <Card tone="soft" className="grid gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="lc-side-h" className="h4">
            {t("tools.lc.title")}
          </h2>
          <Badge tone="lime">{t("tools.lc.readonly")}</Badge>
        </div>
        {body}
      </Card>
    </aside>
  );
}

/**
 * One style for an amount with its unit across the builder: the figure in Unbounded, the unit (PCS, USD, кг) small in
 * Onest — «100 000 PCS», «5 USD». Dates and plain text pass through as they are.
 */
function AmountText({ value }: { value: string }) {
  const m = /^([−+-]?\s?[\d\u00a0\u202f ,.]*\d)\s+(\S+)$/.exec(value);
  if (!m || /^\d{2}\.\d{2}\.\d{4}$/.test(value)) return <span className={/^\d/.test(value) ? "num" : "font-semibold"}>{value}</span>;
  return (
    <span className="whitespace-nowrap">
      <span className="num">{m[1]}</span>
      <span className="ml-[0.3em] font-sans text-[max(12px,0.72em)] font-semibold tracking-normal text-ink-2">{m[2]}</span>
    </span>
  );
}

/* ───────────────────────── step 1 ───────────────────────── */

/** 1 — 2 — 3 with a connecting line; done steps get a lime check, the current one is black. Labels of other steps hide on phones. */
function Stepper({ idx }: { idx: number }) {
  const { t } = useI18n();
  const steps = [t("tools.b.step1"), t("tools.b.step2"), t("tools.b.step3")];
  return (
    <ol className="m-0 flex list-none flex-wrap items-center gap-x-2 gap-y-2 p-0" aria-label={t("tools.b.steps")}>
      {steps.map((s, i) => {
        const done = i < idx;
        const cur = i === idx;
        return (
          <li key={i} aria-current={cur ? "step" : undefined} className="flex items-center gap-2">
            {i > 0 ? <span aria-hidden="true" className={cx("h-[1.5px] w-4 rounded-full sm:w-8", i <= idx ? "bg-ink" : "bg-ink/15")} /> : null}
            <span
              className={cx(
                "grid h-7 w-7 shrink-0 place-items-center rounded-full border-[1.5px] font-display text-[0.75rem] font-bold tabular-nums",
                done ? "border-ink bg-lime text-ink" : cur ? "border-ink bg-ink text-white" : "border-ink/20 bg-white text-ink-3",
              )}
              aria-hidden="true"
            >
              {done ? <Icon name="check" size={14} /> : i + 1}
            </span>
            <span className={cx("whitespace-nowrap text-sm font-semibold", cur ? "text-ink" : "text-ink-3 max-sm:sr-only")}>{s}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** Titles as they are printed on the documents themselves (English, like the paper). */
const PAPER_TITLE: Record<DraftDocType, string> = {
  INVOICE: "Commercial invoice",
  PACKING_LIST: "Packing list",
  CERT_ORIGIN_APPLICATION: "Certificate of origin",
  CMR_INSTRUCTIONS: "CMR instructions",
  COVER_LETTER: "Cover letter",
};
const PAPER_TINT: Record<DraftDocType, string> = {
  INVOICE: "#7df0c0",
  PACKING_LIST: "#ffd36e",
  CERT_ORIGIN_APPLICATION: "#ffa3d9",
  CMR_INSTRUCTIONS: "#9db8ff",
  COVER_LETTER: "#e4e8f2",
};

/** Five small sheets fanned out — what the user gets, drawn as the product itself (no abstract sticker). */
function PaperStack() {
  const order = [...DRAFT_TYPES].reverse();
  return (
    <div className="relative mx-auto h-[270px] w-[300px]" aria-hidden="true">
      {order.map((dt, i) => {
        const k = i - (order.length - 1) / 2;
        const front = i === order.length - 1;
        return (
          <div
            key={dt}
            className="absolute left-1/2 top-1/2 grid h-[220px] w-[172px] content-start gap-2 rounded-[12px] border-[1.5px] border-ink bg-white p-3 text-ink"
            style={{ transform: `translate(-50%, -50%) translateX(${k * 26}px) translateY(${Math.abs(k) * 8}px) rotate(${k * 6}deg)`, zIndex: i }}
          >
            <span className="h-[18px] rounded-[5px] border-[1.5px] border-ink" style={{ background: PAPER_TINT[dt] }} />
            {front ? <span className="font-sans text-[12px] font-extrabold uppercase leading-[1.1] tracking-[0.04em]">{PAPER_TITLE[dt]}</span> : <span className="h-[7px] w-[64%] rounded-full bg-ink/70" />}
            <span className="mt-1 grid gap-1.5">
              <span className="h-[5px] w-[85%] rounded-full bg-ink/12" />
              <span className="h-[5px] w-[70%] rounded-full bg-ink/12" />
              <span className="h-[5px] w-[78%] rounded-full bg-ink/12" />
            </span>
            {front ? (
              <span className="mt-2 grid grid-cols-[1fr_auto] gap-1.5 border-t-[1.5px] border-ink pt-2">
                <span className="h-[5px] w-[60%] self-center rounded-full bg-ink/12" />
                <span className="h-[9px] w-[52px] rounded-full bg-lime ring-[1.5px] ring-ink" />
                <span className="h-[5px] w-[45%] self-center rounded-full bg-ink/12" />
                <span className="h-[9px] w-[40px] rounded-full bg-ink/80" />
              </span>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

/** Step 1 hero: the main action of the builder — one form, five documents. */
function KitHero({ onStart }: { onStart: () => void }) {
  const { t } = useI18n();
  return (
    <section aria-labelledby="b-kit-hero-h" className="panel grid items-center gap-8 bg-dark p-6 text-white sm:p-8 md:p-10 lg:grid-cols-[minmax(0,1fr)_320px] lg:py-8">
      <div className="relative grid max-w-[40rem] justify-items-start gap-5">
        <span className="badge badge-lime">{t("tools.kit.badge")}</span>
        <h2 id="b-kit-hero-h" className="h2 text-balance text-white">
          {t("tools.kit.title")}
        </h2>
        <p className="m-0 max-w-[36em] text-white/75">{t("tools.kit.text")}</p>
        <Button variant="lime" size="l" icon="sparkle" arrow onClick={onStart} className="mt-1 max-sm:w-full">
          {t("tools.kit.start")}
        </Button>
      </div>
      <div className="hidden lg:block">
        <PaperStack />
      </div>
    </section>
  );
}

/** «Или один документ»: one calm list card, a row per document (icon · name · what goes in · arrow). */
function SingleDocList({ onChoose }: { onChoose: (dt: DraftDocType) => void }) {
  const { t } = useI18n();
  return (
    <section aria-labelledby="b-choose-h" className="grid gap-4">
      <h2 id="b-choose-h" className="h3">
        {t("tools.kit.or")}
      </h2>
      <ul className="m-0 grid list-none gap-0 overflow-hidden rounded-card-l border border-line bg-white p-0 shadow-card md:grid-cols-2">
        {DRAFT_TYPES.map((dt, i) => (
          <li key={dt} className={cx("border-line", i < DRAFT_TYPES.length - 1 && "border-b", i === DRAFT_TYPES.length - 1 ? "md:col-span-2" : i % 2 === 0 && "md:border-r")}>
            <button
              type="button"
              onClick={() => onChoose(dt)}
              className="group flex min-h-[84px] w-full items-center gap-4 px-5 py-4 text-left transition-colors hover:bg-bg-2 focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-blue md:px-6"
            >
              <DocTypeIcon docType={DRAFT_ICON[dt]} boxed size={22} />
              <span className="grid min-w-0 flex-1 gap-0.5">
                <span className="font-display text-[0.98rem] font-bold leading-tight tracking-[-0.01em] max-sm:font-sans max-sm:text-[1.02rem] max-sm:tracking-normal">{t(`tools.b.type.${dt}`)}</span>
                <span className="text-sm text-ink-3">{t(`tools.b.typeDesc.${dt}`)}</span>
              </span>
              <span className="sr-only">{t("tools.b.start")}</span>
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full border-[1.5px] border-ink bg-white transition-[transform,background] duration-300 ease-bounce group-hover:-rotate-45 group-hover:bg-lime" aria-hidden="true">
                <Icon name="arrow-right" size={18} />
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ───────────────────────── previous drafts ───────────────────────── */

/** Drafts made by one «Собрать весь комплект» run are created seconds apart — group them as one set. */
const KIT_GAP_MS = 3 * 60 * 1000;
type DraftGroup = { kind: "kit"; items: DraftDocument[] } | { kind: "type"; items: DraftDocument[] };
const typeOrder = (d: DraftDocument) => DRAFT_TYPES.indexOf(d.docType);

/**
 * Newest first. Kit runs become one set (documents in the usual order: invoice → … → cover letter); single drafts of
 * the same document type fold under the newest one («ещё 2»), so three packing-list attempts read as one line.
 */
export function groupDrafts(drafts: DraftDocument[]): DraftGroup[] {
  const runs: Array<{ kit: boolean; items: DraftDocument[] }> = [];
  let cur: DraftDocument[] = [];
  const flush = () => {
    if (!cur.length) return;
    const types = new Set(cur.map((d) => d.docType));
    if (cur.length >= 3 && types.size === cur.length) runs.push({ kit: true, items: [...cur].sort((a, b) => typeOrder(a) - typeOrder(b)) });
    else for (const d of cur) runs.push({ kit: false, items: [d] });
    cur = [];
  };
  for (const d of drafts) {
    const prev = cur[cur.length - 1];
    const close = prev && Math.abs(Date.parse(prev.createdAt) - Date.parse(d.createdAt)) <= KIT_GAP_MS && !cur.some((x) => x.docType === d.docType);
    if (prev && !close) flush();
    cur.push(d);
  }
  flush();
  const out: DraftGroup[] = [];
  const byType = new Map<DraftDocType, DraftDocument[]>();
  for (const r of runs) {
    if (r.kit) {
      out.push({ kind: "kit", items: r.items });
      continue;
    }
    const d = r.items[0];
    const list = byType.get(d.docType);
    if (list) list.push(d);
    else {
      const fresh = [d];
      byType.set(d.docType, fresh);
      out.push({ kind: "type", items: fresh });
    }
  }
  return out;
}

const kitPrintHref = (dealHref: string, items: DraftDocument[]) => `${dealHref}/builder/kit?ids=${items.map((d) => encodeURIComponent(d.id)).join(",")}`;

function DraftList({ drafts, warnCount, onOpen, dealHref }: { drafts: DraftDocument[]; warnCount: (d: DraftDocument) => number; onOpen: (d: DraftDocument) => void; dealHref: string }) {
  const { t } = useI18n();
  const groups = groupDrafts(drafts);
  const [unfold, setUnfold] = useState<Set<string>>(() => new Set());
  const when = (d: DraftDocument) => {
    const w = tashkentParts(d.createdAt);
    return `${fmtIsoDate(w.day)}, ${w.time}`;
  };
  const status = (d: DraftDocument) => (
    <>
      {d.attachedDocumentVersionId ? <Badge tone="ok">{t("tools.b.inDeal")}</Badge> : <Badge>{t("tools.b.draft")}</Badge>}
      {warnCount(d) ? <Badge tone="warn">{t("tools.b.warningsN", { n: warnCount(d) })}</Badge> : null}
    </>
  );
  const row = (d: DraftDocument, opts: { older?: boolean } = {}) => (
    <button
      type="button"
      onClick={() => onOpen(d)}
      className={cx(
        "flex min-h-[64px] w-full items-center gap-3 py-3 pr-4 text-left transition-colors hover:bg-bg-2 focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-blue sm:gap-4 sm:pr-6",
        opts.older ? "pl-[60px] sm:pl-[72px]" : "pl-4 sm:pl-6",
      )}
    >
      {opts.older ? null : <DocTypeIcon docType={DRAFT_ICON[d.docType]} boxed size={18} className="ico-tile-s" />}
      <span className="grid min-w-0 flex-1 gap-1">
        <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          {opts.older ? null : (
            <span className="truncate font-semibold">
              {t(`tools.b.type.${d.docType}`)}
              {d.number ? (
                <>
                  {" "}
                  <span className="whitespace-nowrap text-ink-3">· {d.number}</span>
                </>
              ) : null}
            </span>
          )}
          {opts.older && d.number ? <span className="whitespace-nowrap font-semibold">{d.number}</span> : null}
        </span>
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-3 tabular-nums">
          <span className="whitespace-nowrap">{when(d)}</span>
          {status(d)}
        </span>
      </span>
      <Icon name="arrow-right" size={18} className="shrink-0 text-ink-3" />
    </button>
  );

  return (
    <section aria-labelledby="b-list-h" className="grid gap-4">
      <div className="flex items-baseline gap-3">
        <h2 id="b-list-h" className="h3">
          {t("tools.b.listTitle")}
        </h2>
        {drafts.length ? <span className="num text-lg text-ink-3">{drafts.length}</span> : null}
      </div>
      {drafts.length === 0 ? (
        <p className="m-0 flex min-h-[72px] items-center gap-3 rounded-card-l border-[1.5px] border-dashed border-ink/25 px-5 text-ink-3">
          <Icon name="files" size={20} />
          {t("tools.b.listEmpty")}
        </p>
      ) : (
        <div className="grid gap-3">
          {groups.map((g) => {
            if (g.kind === "kit") {
              const warns = g.items.reduce((n, d) => n + warnCount(d), 0);
              const inDeal = g.items.filter((d) => d.attachedDocumentVersionId).length;
              const newest = g.items.reduce((a, b) => (a.createdAt > b.createdAt ? a : b));
              return (
                <article key={`kit-${newest.id}`} className="overflow-hidden rounded-card-l border border-line bg-white shadow-card" aria-label={t("tools.b.kitGroup", { when: when(newest) })}>
                  <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line px-4 py-3.5 sm:px-6">
                    <span className="ico-tile ico-tile-s shrink-0 max-sm:hidden" aria-hidden="true">
                      <Icon name="files" size={18} />
                    </span>
                    <span className="grid min-w-0 flex-1 gap-0.5">
                      <span className="font-display text-[1rem] font-bold tracking-[-0.01em]">{t("tools.b.kitTitle")}</span>
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-3 tabular-nums">
                        <span className="whitespace-nowrap">{when(newest)}</span>
                        <span aria-hidden="true">·</span>
                        <span className="whitespace-nowrap">{t("tools.b.kitGroupN", { n: g.items.length })}</span>
                        {inDeal === g.items.length ? <Badge tone="ok">{t("tools.b.inDeal")}</Badge> : null}
                        {warns ? <Badge tone="warn">{t("tools.b.warningsN", { n: warns })}</Badge> : null}
                      </span>
                    </span>
                    <Button size="s" variant="ghost" icon="print" href={kitPrintHref(dealHref, g.items)} className="max-sm:w-10 max-sm:px-0" aria-label={t("tools.kit.printAll")}>
                      <span className="hide-phone">{t("tools.kit.printAll")}</span>
                    </Button>
                  </header>
                  <ul className="m-0 grid list-none gap-0 p-0 sm:grid-cols-5">
                    {g.items.map((d) => (
                      <li key={d.id} className="border-b border-line last:border-b-0 sm:border-b-0 sm:border-r sm:last:border-r-0">
                        <button
                          type="button"
                          onClick={() => onOpen(d)}
                          className="flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-bg-2 focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-blue sm:grid sm:min-h-[112px] sm:content-start sm:gap-2 sm:px-4 sm:py-4"
                        >
                          <DocTypeIcon docType={DRAFT_ICON[d.docType]} boxed size={16} className="ico-tile-s" />
                          <span className="min-w-0 flex-1 font-semibold leading-snug">{t(`tools.b.short.${d.docType}`)}</span>
                          <span className="flex shrink-0 flex-wrap items-center gap-1.5">
                            {warnCount(d) ? (
                              <Badge tone="warn">{t("tools.b.warningsN", { n: warnCount(d) })}</Badge>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-sm font-semibold text-mint-ink">
                                <Icon name="check" size={14} />
                                {t("tools.kit.noWarningsShort")}
                              </span>
                            )}
                          </span>
                          <Icon name="arrow-right" size={16} className="shrink-0 text-ink-3 sm:hidden" />
                        </button>
                      </li>
                    ))}
                  </ul>
                </article>
              );
            }
            const [head, ...older] = g.items;
            const key = `type-${head.docType}`;
            const isOpen = unfold.has(key);
            return (
              <div key={key} className="overflow-hidden rounded-card-l border border-line bg-white shadow-card">
                {row(head)}
                {older.length ? (
                  <>
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() =>
                        setUnfold((s) => {
                          const n = new Set(s);
                          if (n.has(key)) n.delete(key);
                          else n.add(key);
                          return n;
                        })
                      }
                      className="flex min-h-10 w-full items-center gap-1.5 border-t border-line pl-[60px] pr-4 text-left text-sm font-semibold text-ink-2 hover:bg-bg-2 hover:text-ink sm:pl-[72px]"
                    >
                      {t("tools.b.olderN", { n: older.length })}
                      <Icon name="chevron-down" size={16} className={cx("transition-transform", isOpen && "rotate-180")} />
                    </button>
                    {isOpen ? (
                      <ul className="m-0 list-none border-t border-line bg-bg-2/50 p-0">
                        {older.map((d) => (
                          <li key={d.id} className="border-b border-line last:border-b-0">
                            {row(d, { older: true })}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

/* ───────────────────────── whole set ───────────────────────── */

function KitRun({
  items,
  warnCount,
  fixCount,
  dealHref,
  attaching,
  onAttachAll,
  onRetry,
  onOpen,
  onEdit,
}: {
  items: KitItem[];
  warnCount: (d: DraftDocument) => number;
  fixCount: (d: DraftDocument) => number;
  dealHref: string;
  attaching: boolean;
  onAttachAll: () => void;
  onRetry: (dt: DraftDocType) => void;
  onOpen: (d: DraftDocument) => void;
  onEdit: () => void;
}) {
  const { t, lang } = useI18n();
  const done = items.filter((x) => x.state === "done").length;
  const running = items.some((x) => x.state === "build" || x.state === "wait");
  const failed = items.filter((x) => x.state === "error").length;
  const ready = items.filter((x) => x.state === "done" && x.draft);
  const toAttach = ready.filter((x) => !x.draft!.attachedDocumentVersionId).length;
  const allInDeal = ready.length > 0 && toAttach === 0;
  const warns = ready.reduce((n, x) => n + warnCount(x.draft!), 0);
  const warnDocs = ready.filter((x) => warnCount(x.draft!) > 0).length;
  const cleanDocs = ready.length - warnDocs;
  const fixable = ready.reduce((n, x) => n + fixCount(x.draft!), 0);
  const facts = kitFacts(items, lang, t);
  const state = running ? "run" : failed ? "partial" : "done";
  /** Green means good everywhere in the product: the check and «готов» only when nothing is left to look at. */
  const clean = state === "done" && warns === 0;
  const pct = (n: number) => `${(n / Math.max(1, items.length)) * 100}%`;

  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
      <section className="card grid min-w-0 gap-0 overflow-hidden" style={{ padding: 0 }} aria-labelledby="b-kitrun-h">
        <header className="grid gap-3 border-b border-line px-5 pb-5 pt-5 sm:px-7 sm:pt-6">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <h2 id="b-kitrun-h" className="h3 flex items-center gap-3">
              {clean ? (
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full border-[1.5px] border-ink bg-lime" aria-hidden="true">
                  <Icon name="check" size={18} />
                </span>
              ) : state === "done" ? (
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full border-[1.5px] border-ink bg-amber" aria-hidden="true">
                  <Icon name="alert" size={18} />
                </span>
              ) : state === "run" ? (
                <Spinner size={22} />
              ) : null}
              {clean ? t("tools.kit.readyTitle") : state === "done" ? t("tools.kit.doneWarnTitle", { w: warns }) : t("tools.kit.resultTitle")}
            </h2>
            <span className={cx("num text-lg tabular-nums", state === "done" && "sr-only")} aria-live="polite">
              {t("tools.kit.progress", { done, total: items.length })}
            </span>
          </div>
          {state === "run" || clean ? (
            <ProgressBar value={done} max={items.length} label={t("tools.kit.progress", { done, total: items.length })} className="is-lime" />
          ) : (
            /* clean drafts lime, drafts with remarks amber, the ones that failed stay empty */
            <div className="flex h-2.5 w-full gap-[3px] overflow-hidden rounded-pill bg-ink/10" aria-hidden="true">
              {cleanDocs ? <span className="h-full rounded-pill bg-lime" style={{ width: pct(cleanDocs) }} /> : null}
              {warnDocs ? <span className="h-full rounded-pill bg-amber" style={{ width: pct(warnDocs) }} /> : null}
            </div>
          )}
          {clean ? <p className="m-0 text-sm text-ink-2">{t("tools.kit.cleanSummary")}</p> : null}
          {state !== "run" && !clean ? (
            <p className="m-0 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink-2">
              <span className="inline-flex items-center gap-1.5 font-semibold tabular-nums">
                <span className="h-2.5 w-2.5 rounded-full border border-ink bg-lime" aria-hidden="true" />
                {t("tools.kit.segClean", { n: cleanDocs })}
              </span>
              <span className="inline-flex items-center gap-1.5 font-semibold tabular-nums">
                <span className="h-2.5 w-2.5 rounded-full bg-amber" aria-hidden="true" />
                {t("tools.kit.segWarn", { n: warnDocs })}
              </span>
              {warns ? <span className="text-ink-3">{t("tools.kit.warnOpen")}</span> : null}
            </p>
          ) : null}
        </header>
        <ol className="m-0 grid list-none gap-0 p-0 sm:grid-cols-2 2xl:grid-cols-3">
          {items.map((x, i) => {
            const d = x.draft;
            const w = d ? warnCount(d) : 0;
            const printHref = d ? `${dealHref}/builder/${encodeURIComponent(d.id)}` : null;
            return (
              <li key={x.type} className={cx("flex min-w-0 items-center gap-3 border-b border-line px-5 py-4 last:border-b-0 sm:px-7", i === items.length - 1 ? "sm:col-span-2 2xl:col-span-1" : "sm:[&:nth-child(odd)]:border-r")}>
                <span className="relative shrink-0">
                  <DocTypeIcon docType={DRAFT_ICON[x.type]} boxed size={20} />
                  {x.state === "done" ? (
                    <span className="absolute -bottom-1 -right-1 grid h-5 w-5 place-items-center rounded-full border-[1.5px] border-white bg-ink text-lime" aria-hidden="true">
                      <Icon name="check" size={11} />
                    </span>
                  ) : null}
                </span>
                <div className="grid min-w-0 flex-1 gap-1">
                  <span className="font-semibold leading-snug">
                    {t(`tools.b.short.${x.type}`)}
                    {d?.number ? (
                      <>
                        {" "}
                        <span className="whitespace-nowrap text-ink-3 tabular-nums">· {d.number}</span>
                      </>
                    ) : null}
                  </span>
                  <span className="flex min-h-6 flex-wrap items-center gap-1.5 text-sm">
                    {x.state === "wait" ? <span className="text-ink-3">{t("tools.kit.st.wait")}</span> : null}
                    {x.state === "build" ? (
                      <span className="inline-flex items-center gap-2 font-semibold text-ink-2" role="status">
                        <Spinner size={14} />
                        {t("tools.kit.st.build")}
                      </span>
                    ) : null}
                    {x.state === "error" ? <span className="font-semibold text-red-ink">{x.error ?? t("tools.kit.st.error")}</span> : null}
                    {x.state === "done" && d ? (
                      <>
                        {d.attachedDocumentVersionId ? <Badge tone="ok">{t("tools.b.inDeal")}</Badge> : null}
                        {w ? (
                          <Badge tone="warn">{t("tools.b.warningsN", { n: w })}</Badge>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-semibold text-mint-ink">
                            <Icon name="check" size={14} />
                            {t("tools.kit.noWarningsShort")}
                          </span>
                        )}
                      </>
                    ) : null}
                  </span>
                </div>
                {x.state === "done" && d && printHref ? (
                  <span className="flex shrink-0 items-center gap-1">
                    <Button size="s" variant="ghost" iconOnly icon="print" href={printHref} aria-label={`${t("tools.kit.print")}: ${t(`tools.b.type.${x.type}`)}`} title={t("tools.kit.print")} />
                    <Button size="s" variant="white" iconOnly icon="arrow-right" onClick={() => onOpen(d)} aria-label={`${t("tools.kit.open")}: ${t(`tools.b.type.${x.type}`)}`} title={t("tools.kit.open")} />
                  </span>
                ) : null}
                {x.state === "error" ? (
                  <Button size="s" variant="white" icon="refresh" onClick={() => onRetry(x.type)} className="shrink-0">
                    {t("tools.kit.retry")}
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ol>
      </section>

      {/* phones: the documents and their remarks first, the totals and actions after them */}
      <aside className="grid gap-4 xl:sticky xl:top-[calc(var(--nav-h)+84px)]" aria-label={t("tools.b.side")}>
        <Card className="grid gap-4">
          {facts.length ? (
            <dl className="m-0 grid gap-0">
              {facts.map((f) => (
                <div key={f.label} className="flex items-baseline justify-between gap-4 border-b border-line py-2.5 first:pt-0 last:border-b-0">
                  <dt className="text-sm text-ink-3">{f.label}</dt>
                  <dd className="m-0 text-right">
                    <AmountText value={f.value} />
                  </dd>
                </div>
              ))}
            </dl>
          ) : null}
          <div className="grid gap-2">
            {allInDeal ? (
              <>
                <p className="notice notice-ok m-0">
                  <Icon name="check" size={18} />
                  <span>{t("tools.kit.allInDeal")}</span>
                </p>
                <Button href={`${dealHref}?tab=documents`} variant="dark" arrow block>
                  {t("tools.b.openDocs")}
                </Button>
              </>
            ) : fixable && !running ? (
              /* remarks that the data can fix: fixing comes first, attaching stays possible */
              <>
                <Button variant="dark" icon="edit" block onClick={onEdit}>
                  {t("tools.kit.edit")}
                </Button>
                <Button variant="white" icon="plus" block loading={attaching} disabled={toAttach === 0} onClick={onAttachAll}>
                  {t("tools.kit.attachAll")}
                </Button>
              </>
            ) : (
              <Button variant="dark" icon="plus" block loading={attaching} disabled={running || toAttach === 0} onClick={onAttachAll}>
                {t("tools.kit.attachAll")}
              </Button>
            )}
            <Button
              variant={fixable && !running && !allInDeal ? "ghost" : "white"}
              icon="print"
              block
              href={ready.length ? kitPrintHref(dealHref, ready.map((x) => x.draft!)) : undefined}
              disabled={running || !ready.length}
            >
              {t("tools.kit.printAll")}
            </Button>
            {fixable && !running && !allInDeal ? null : (
              <Button variant="ghost" icon="edit" block disabled={running} onClick={onEdit}>
                {t("tools.kit.edit")}
              </Button>
            )}
          </div>
          {allInDeal ? null : <p className="m-0 text-sm text-ink-3">{fixable && !running ? t("tools.b.attachWarnHint") : t("tools.kit.attachHint")}</p>}
        </Card>
      </aside>
    </div>
  );
}

/** Totals the draft template printed on the papers (labels as in src/lib/ai/drafts.ts TOTAL_LABELS). */
const TOTAL = { quantity: "Total quantity", amount: "Total amount", packages: "Total packages", gross: "Total gross weight" } as const;

/** What went into the set, as rows — read from the built drafts' printed totals (the template computed them). */
function kitFacts(items: KitItem[], lang: Lang, t: (k: string, v?: Record<string, string | number>) => string): Array<{ label: string; value: string }> {
  const drafts = items.map((x) => x.draft).filter((d): d is DraftDocument => !!d);
  const total = (label: string) => {
    for (const dt of ["INVOICE", "PACKING_LIST", "CMR_INSTRUCTIONS", "CERT_ORIGIN_APPLICATION"] as DraftDocType[]) {
      const v = drafts.find((d) => d.docType === dt)?.totals.find((x) => x.label === label)?.value;
      if (v) return v;
    }
    return null;
  };
  const out: Array<{ label: string; value: string }> = [];
  const inv = drafts.find((d) => d.docType === "INVOICE");
  if (inv?.number) out.push({ label: t("tools.kit.f.invoice"), value: inv.number });
  const q = total(TOTAL.quantity);
  if (q) out.push({ label: t("tools.b.quantity"), value: q.replace(/ (?=[A-Z]+$)/, "\u00a0") });
  const p = total(TOTAL.packages);
  if (p) out.push({ label: t("tools.kit.f.places"), value: p.replace(/ (?=[A-Z]+$)/, "\u00a0") });
  const g = total(TOTAL.gross);
  const gn = g ? parseNum(g.replace(/\s*KG$/i, "")) : null;
  if (gn !== null) out.push({ label: t("tools.kit.f.gross"), value: `${num(gn, lang)}\u00a0${t("tools.unit.kg")}` });
  const a = total(TOTAL.amount);
  const am = a ? /^([A-Z]{3})\s+(.+)$/.exec(a) : null;
  const an = am ? parseNum(am[2]) : null;
  if (am && an !== null) out.push({ label: t("tools.kit.f.amount"), value: money(an, am[1], lang) });
  return out;
}
