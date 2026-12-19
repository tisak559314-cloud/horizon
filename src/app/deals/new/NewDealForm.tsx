"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { api, ApiClientError } from "@/lib/api-client";
import { useI18n } from "@/lib/i18n";
import { SHIPPING_DOC_TYPES, type BankRole, type Deal, type DealMode, type DocType, type Lang, type TransportMode } from "@/lib/types";
import { Button } from "@/components/ui/Button";
import { Chip, ChipGroup } from "@/components/ui/Chip";
import { Dropzone, type FileUploadState } from "@/components/ui/Dropzone";
import { Field, Input, Select } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { PageHeader } from "@/components/ui/PageHeader";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { Spinner } from "@/components/ui/Spinner";
import { useToast } from "@/components/ui/Toast";
import { UPLOAD_ACCEPT, uploadForm } from "@/components/ui/upload";
import { acceptLabel, cx, uploadPercent } from "@/components/ui/utils";
import { RequireAuth } from "@/components/shell/RequireAuth";
import { ModeChoice } from "@/components/shell/ModeChoice";
import { useStartDemo } from "@/components/shell/useStartDemo";

// the one accepted-formats list (shared with the deal page uploads)
const ACCEPT = UPLOAD_ACCEPT;
const BANKS = [
  { id: "KDB", name: "KDB Bank Uzbekistan" },
  { id: "TRUST", name: "Trustbank" },
  { id: "OTHER", name: "" },
] as const;
type BankId = (typeof BANKS)[number]["id"];
// «не знаю» = nothing chosen (sent as "unknown"): no option is preselected for the user
const BANK_ROLES: BankRole[] = ["advising", "nominated", "confirming"];
const TRANSPORTS: TransportMode[] = ["road", "sea", "air"];
const LANGS: Lang[] = ["ru", "uz", "en"];

type JobStatus = FileUploadState["status"];
interface Job {
  key: string;
  name: string;
  status: JobStatus;
  percent?: number;
  error?: string;
}

/** Server upload errors with a known code get a translated, actionable line; others keep the server's text. */
const KNOWN_UPLOAD_ERRORS = new Set(["empty_file", "corrupt_file", "encrypted_pdf"]);

const fileKey = (f: File) => `${f.name}:${f.size}:${f.lastModified}`;

/** `maxMb` comes from the server's upload limit (MAX_UPLOAD_BYTES), so the hint and the check never drift from it. */
export function NewDealForm({ maxMb }: { maxMb: number }) {
  return (
    <RequireAuth>
      <Form maxMb={maxMb} />
    </RequireAuth>
  );
}

function Form({ maxMb }: { maxMb: number }) {
  const { t, lang } = useI18n();
  const router = useRouter();
  const params = useSearchParams();
  const { error: toastError } = useToast();
  const { start, busy: demoBusy } = useStartDemo();
  const initialMode = params.get("mode");
  const [mode, setMode] = useState<DealMode | null>(initialMode === "check" || initialMode === "roadmap" ? initialMode : null);

  const [title, setTitle] = useState("");
  const [bank, setBank] = useState<BankId | "">("");
  const [bankOther, setBankOther] = useState("");
  const [bankRole, setBankRole] = useState<BankRole | null>(null);
  const [reportLanguage, setReportLanguage] = useState<Lang>(lang);
  const [transport, setTransport] = useState<TransportMode | null>(null);
  const [lcFiles, setLcFiles] = useState<File[]>([]);
  const [docFiles, setDocFiles] = useState<File[]>([]);
  const [docTypes, setDocTypes] = useState<Record<string, DocType | "">>({});
  const [touched, setTouched] = useState(false);
  /** Phones: «Детали сделки» is folded into one row until opened (null = not touched: open when something is filled). */
  const [detailsUserOpen, setDetailsUserOpen] = useState<boolean | null>(null);

  const [phase, setPhase] = useState<"idle" | "creating" | "uploading" | "failed" | "done">("idle");
  const [jobs, setJobs] = useState<Job[]>([]);
  const [dealId, setDealId] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const lcRef = useRef<HTMLDivElement>(null);
  /** Files already uploaded to this deal (a retry skips them). */
  const uploaded = useRef(new Set<string>());

  const working = phase === "creating" || phase === "uploading" || phase === "done";
  // once the deal exists (an upload failed after it was created) its mode and details are the deal's: a retry only
  // re-sends the files, so editing them here would be silently ignored — they are locked and changed in the deal itself
  const created = dealId !== null;
  const detailsLocked = working || created;
  const lcMissing = lcFiles.length === 0;
  const doneCount = jobs.filter((j) => j.status === "done").length;

  const detailsFilled = !!(title.trim() || bank || bankRole || transport);
  const detailsOpen = detailsUserOpen ?? detailsFilled;

  const bankName = useMemo(() => {
    if (bank === "OTHER") return bankOther.trim() || null;
    return BANKS.find((b) => b.id === bank)?.name || null;
  }, [bank, bankOther]);

  const chooseMode = (m: DealMode) => {
    // the choice collapses into a compact switch, so the upload step appears right under it — no scroll jump
    setMode(m);
    const url = new URL(window.location.href);
    url.searchParams.set("mode", m);
    window.history.replaceState(null, "", url.toString());
  };

  const setJob = (key: string, patch: Partial<Job>) => setJobs((js) => js.map((j) => (j.key === key ? { ...j, ...patch } : j)));

  const errorText = (e: unknown): string => {
    if (e instanceof ApiClientError) {
      if (e.code === "network") return t("common.upload.offline");
      if (e.code === "file_too_large") return t("common.reject.big", { n: maxMb });
      if (e.code === "unsupported_type") return t("common.reject.type", { f: acceptLabel(ACCEPT) });
      if (KNOWN_UPLOAD_ERRORS.has(e.code)) return t(`common.upload.err.${e.code}`);
      return e.message || t("common.upload.error");
    }
    return e instanceof Error ? e.message : t("common.upload.error");
  };

  const upload = async (id: string, file: File, docType: DocType | "", key: string) => {
    setJob(key, { status: "uploading", percent: 0, error: undefined });
    const fd = new FormData();
    fd.append("file", file);
    if (docType) fd.append("docType", docType);
    try {
      await uploadForm(`/api/deals/${id}/documents`, fd, (p) => {
        const percent = uploadPercent(p.loaded, p.total);
        // every byte is out: the server is now reading the file (text layer / AI), which can take a few seconds
        setJob(key, percent >= 100 ? { status: "processing", percent } : { status: "uploading", percent });
      });
      setJob(key, { status: "done", percent: 100 });
      return true;
    } catch (e) {
      setJob(key, { status: "error", error: errorText(e) });
      return false;
    }
  };

  /** Retry one failed file in place (the deal already exists); opens the deal when nothing is left to fix. */
  const retryOne = async (file: File, docType: DocType | "") => {
    if (!dealId) return;
    const key = fileKey(file);
    setPhase("uploading");
    const ok = await upload(dealId, file, docType, key);
    if (ok) uploaded.current.add(key);
    const allDone = jobs.every((j) => j.key === key ? ok : j.status === "done");
    if (allDone) {
      setPhase("done");
      router.push(`/deals/${dealId}`);
    } else setPhase("failed");
  };

  const stateOf = (f: File, docType: DocType | ""): FileUploadState | undefined => {
    const job = jobs.find((j) => j.key === fileKey(f));
    if (!job) return undefined;
    return {
      status: job.status,
      percent: job.percent,
      message: job.error,
      onRetry: job.status === "error" && phase === "failed" && dealId ? () => void retryOne(f, docType) : undefined,
    };
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (lcMissing) {
      // the main button sits far below the LC field: bring the field and its error into view, focus its picker
      // (after React commits the error line under it, so the whole field lands in view)
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      setTimeout(() => {
        lcRef.current?.querySelector<HTMLElement>('[role="button"]')?.focus({ preventScroll: true });
        lcRef.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
      }, 0);
      return;
    }
    if (!mode || working) return;

    const shipping = mode === "check" ? docFiles : [];
    const all: Array<{ file: File; docType: DocType | "" }> = [
      { file: lcFiles[0], docType: "LC" },
      ...shipping.map((f) => ({ file: f, docType: docTypes[fileKey(f)] ?? "" })),
    ];
    setJobs(all.map(({ file }) => ({ key: fileKey(file), name: file.name, status: uploaded.current.has(fileKey(file)) ? "done" : "waiting" })));

    let id = dealId;
    if (!id) {
      setPhase("creating");
      try {
        const r = await api<{ deal: Deal }>("/api/deals", {
          method: "POST",
          body: { title: title.trim() || undefined, mode, reportLanguage, transportMode: transport ?? undefined, bankName, bankRole: bankRole ?? undefined },
        });
        id = r.deal.id;
        setDealId(id);
      } catch (err) {
        setPhase("failed");
        toastError(t("new.createError"), err instanceof Error ? err.message : undefined);
        return;
      }
    }

    setPhase("uploading");
    let ok = true;
    // LC first so the backend can extract terms before the shipping documents are compared.
    for (const { file, docType } of all) {
      const key = fileKey(file);
      if (uploaded.current.has(key)) continue;
      const done = await upload(id, file, docType, key);
      if (done) uploaded.current.add(key);
      ok = done && ok;
    }
    if (ok) {
      setPhase("done");
      router.push(`/deals/${id}`);
    } else {
      setPhase("failed");
    }
  };

  return (
    <div className="page-narrow pb-16">
      <PageHeader title={t("new.title")} back={{ href: "/deals", label: t("nav.deals") }} />

      <section aria-labelledby="step1" className="grid gap-4">
        <h2 id="step1" className="step-h">
          <StepNum n={1} done={!!mode} />
          {t("new.step1")}
        </h2>
        <ModeChoice value={mode} onSelect={chooseMode} compact={!!mode} disabled={created} />
      </section>

      {mode && (
        <form ref={formRef} onSubmit={submit} className="mt-9 grid scroll-mt-24 gap-4" noValidate aria-labelledby="step2">
          <h2 id="step2" className="step-h">
            <StepNum n={2} done={!lcMissing} />
            {t(mode === "check" ? "new.step2.check" : "new.step2.roadmap")}
          </h2>

          <div className="card grid gap-5">
            <div ref={lcRef} className="scroll-mt-24">
              <Field label={t("new.lc")} aside={t("common.required")} error={touched && lcMissing ? t("new.lcRequired") : undefined}>
                <Dropzone
                  label={t("new.lc")}
                  files={lcFiles}
                  onChange={setLcFiles}
                  accept={ACCEPT}
                  maxMb={maxMb}
                  hint={t("new.lcHint", { f: acceptLabel(ACCEPT), n: maxMb })}
                  invalid={touched && lcMissing}
                  disabled={working}
                  locked={working}
                  showRejected
                  fileState={(f) => stateOf(f, "LC")}
                />
              </Field>
            </div>

            {mode === "check" && (
              <Field label={t("new.docs")} aside={t("new.docsLater")} hint={t("new.docsHint")}>
                <Dropzone
                  label={t("new.docs")}
                  files={docFiles}
                  onChange={setDocFiles}
                  accept={ACCEPT}
                  multiple
                  maxMb={maxMb}
                  disabled={working}
                  locked={working}
                  showRejected
                  fileState={(f) => stateOf(f, docTypes[fileKey(f)] ?? "")}
                  renderFileExtra={(f) => (
                    <Select
                      size="s"
                      aria-label={`${t("new.docType")}: ${f.name}`}
                      value={docTypes[fileKey(f)] ?? ""}
                      disabled={working}
                      onChange={(e) => setDocTypes((m) => ({ ...m, [fileKey(f)]: e.target.value as DocType | "" }))}
                      style={{ width: "auto", maxWidth: "100%", flex: "1 1 200px" }}
                    >
                      <option value="">{t("doctype.auto")}</option>
                      {SHIPPING_DOC_TYPES.map((d) => (
                        <option key={d} value={d}>
                          {t(`doctype.${d}`)}
                        </option>
                      ))}
                    </Select>
                  )}
                />
              </Field>
            )}
          </div>

          {/* phones: the optional step folds into one row, so the main button stays right under the files */}
          <h2 className="step-h mt-5 sm:hidden">
            <button type="button" className="step-toggle" aria-expanded={detailsOpen} aria-controls="step3-body" onClick={() => setDetailsUserOpen(!detailsOpen)}>
              <StepNum n={3} done={false} />
              {t("new.step3")}
              <span className="step-aside">{created ? t("new.detailsLocked") : t("common.optional")}</span>
              <Icon name="chevron-down" size={20} className={cx("step-chev", detailsOpen && "is-open")} />
            </button>
          </h2>
          <h2 id="step3" className="step-h mt-5 max-sm:hidden">
            <StepNum n={3} done={false} />
            {t("new.step3")}
            <span className="step-aside">{created ? t("new.detailsLocked") : t("common.optional")}</span>
          </h2>
          <div id="step3-body" className={cx("card grid gap-5", !detailsOpen && "max-sm:hidden")} role="group" aria-labelledby="step3">
            <Field label={t("new.titleLabel")}>
              <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t("new.titlePh")} disabled={detailsLocked} maxLength={140} />
            </Field>

            <div className="grid gap-5 md:grid-cols-2">
              <Field label={t("new.bank")}>
                <Select value={bank} onChange={(e) => setBank(e.target.value as BankId | "")} disabled={detailsLocked}>
                  <option value="">{t("new.bank.choose")}</option>
                  {BANKS.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.id === "OTHER" ? t("new.bank.other") : b.name}
                    </option>
                  ))}
                </Select>
              </Field>
              {bank === "OTHER" && (
                <Field label={t("new.bankOther")}>
                  <Input value={bankOther} onChange={(e) => setBankOther(e.target.value)} placeholder={t("new.bankOtherPh")} disabled={detailsLocked} />
                </Field>
              )}
            </div>

            <OptionRow label={t("new.bankRole")} hint={`${t("new.bankRoleHint")} · ${t("new.bankRoleUnset")}`}>
              {BANK_ROLES.map((r) => (
                <Chip key={r} selected={bankRole === r} onClick={() => setBankRole((v) => (v === r ? null : r))} disabled={detailsLocked}>
                  {t(`bankRole.${r}`)}
                </Chip>
              ))}
            </OptionRow>

            <OptionRow label={t("new.transport")} hint={transport ? undefined : t("new.transportHint")}>
              {TRANSPORTS.map((m) => (
                <Chip key={m} selected={transport === m} onClick={() => setTransport((v) => (v === m ? null : m))} disabled={detailsLocked}>
                  {t(`transport.${m}`)}
                </Chip>
              ))}
            </OptionRow>
            {transport && transport !== "road" && (
              <p className="notice notice-warn m-0">
                <Icon name="info" size={18} />
                {t("new.manualNote")}
              </p>
            )}

            <OptionRow label={t("new.reportLang")}>
              {LANGS.map((l) => (
                <Chip key={l} selected={reportLanguage === l} onClick={() => setReportLanguage(l)} disabled={detailsLocked}>
                  {t(`lang.${l}`)}
                </Chip>
              ))}
            </OptionRow>
          </div>

          {jobs.length > 0 && phase !== "idle" && (
            <div className={phase === "failed" ? "card card-s grid gap-3 border-[1.5px] border-red" : "card card-s grid gap-3"} aria-live="polite">
              <div className="flex items-center justify-between gap-3 font-bold">
                <span className="inline-flex items-center gap-2.5">
                  {phase === "failed" ? (
                    <span className="grid h-8 w-8 flex-none place-items-center rounded-full bg-red-soft text-red-ink" aria-hidden="true">
                      <Icon name="alert" size={16} stroke={2.4} />
                    </span>
                  ) : (
                    <Spinner size={16} />
                  )}
                  {phase === "creating" ? t("new.progress.create") : phase === "failed" ? t("new.failed") : phase === "done" ? t("new.progress.done") : t("new.progress.upload")}
                </span>
                <span className="shrink-0 whitespace-nowrap text-sm tabular-nums text-ink-3">{t("common.of", { a: doneCount, b: jobs.length })}</span>
              </div>
              <ProgressBar value={doneCount} max={jobs.length} label={t("new.progress.upload")} />
              {phase === "failed" && dealId && (
                <>
                  <p className="m-0 text-sm text-ink-2">{t("new.failedText")}</p>
                  <div className="btn-row">
                    <Button type="submit" variant="dark" icon="refresh" className="cta-phone-block">
                      {t("btn.retry")}
                    </Button>
                    <Button href={`/deals/${dealId}`} arrow className="cta-phone-block">
                      {t("new.openDeal")}
                    </Button>
                  </div>
                </>
              )}
            </div>
          )}

          {/* after a partial failure the card above carries the actions — no second black button */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-4" hidden={phase === "failed" && !!dealId}>
            <Button type="submit" variant="dark" size="l" arrow className="cta-phone-block" loading={phase === "creating" || phase === "uploading" || phase === "done"} disabled={working}>
              {t(mode === "check" ? "new.submit.check" : "new.submit.roadmap")}
            </Button>
            <button
              type="button"
              className="inline-flex min-h-11 items-center gap-2 rounded-full px-2 font-semibold text-blue underline-offset-4 hover:underline disabled:opacity-60"
              onClick={() => void start(mode)}
              disabled={demoBusy !== null || working}
            >
              {demoBusy ? <Spinner size={16} /> : <Icon name="sparkle" size={18} />}
              {t("new.noFiles")}
            </button>
          </div>
        </form>
      )}

      {!mode && (
        <p className="mt-8 text-center">
          <button type="button" className="inline-flex min-h-11 items-center gap-2 rounded-full px-3 font-semibold text-blue underline-offset-4 hover:underline" onClick={() => void start("check")} disabled={demoBusy !== null}>
            {demoBusy ? <Spinner size={16} /> : <Icon name="sparkle" size={18} />}
            {t("new.noFiles")}
          </button>
        </p>
      )}
    </div>
  );
}

function StepNum({ n, done }: { n: number; done: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`grid h-9 w-9 shrink-0 place-items-center rounded-full border-[1.5px] border-ink font-display text-sm font-extrabold ${done ? "bg-lime" : "bg-paper"}`}
    >
      {done ? <Icon name="check" size={16} stroke={2.6} /> : n}
    </span>
  );
}

function OptionRow({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="grid gap-2.5">
      <div className="field-label">
        <span>{label}</span>
        {hint ? <span className="field-hint">{hint}</span> : null}
      </div>
      <ChipGroup label={label}>{children}</ChipGroup>
    </div>
  );
}
