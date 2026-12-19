"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api-client";
import { fmtDate, useT } from "@/lib/i18n";
import type { DealDetail, DocType, DocumentVersion } from "@/lib/types";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { DocTypeIcon } from "@/components/ui/DocTypeIcon";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { Skeleton, Spinner } from "@/components/ui/Spinner";
import { useToast } from "@/components/ui/Toast";
import { cx, fileSize } from "@/components/ui/utils";
import { tashkentParts } from "@/components/shell/format";
import {
  builderHref,
  extractionWarning,
  groupDocuments,
  requiredCoverage,
  type DocGroup,
} from "./helpers";
import { UploadPanel } from "./UploadPanel";
import { errText, useFocusFirstField } from "./useDeal";

const EXTRACTOR_TONE: Record<
  NonNullable<DocumentVersion["extractor"]>,
  BadgeTone
> = {
  ai: "lime",
  text: "info",
  manual: "neutral",
  seed: "neutral",
  generated: "warn",
};

export function DocumentsTab({
  detail,
  presetDocType,
  onChanged,
  onUpload,
}: {
  detail: DealDetail;
  /** Pre-selected type for the upload zone (e.g. from «Загрузить» in the required list). */
  presetDocType: DocType | "auto";
  onChanged: () => void;
  /** «Загрузить» next to a missing document: preset the type and scroll to the upload zone. */
  onUpload?: (docType: DocType) => void;
}) {
  const t = useT();
  const { deal, documents, effectiveTerms } = detail;
  const groups = groupDocuments(documents);
  const coverage = requiredCoverage(effectiveTerms, documents);
  const missing = coverage.filter(
    (c, i) =>
      !c.document && coverage.findIndex((x) => x.docType === c.docType) === i,
  );
  const [newVersionOf, setNewVersionOf] = useState<DocGroup | null>(null);
  const [deleting, setDeleting] = useState<DocumentVersion | null>(null);
  useFocusFirstField(newVersionOf !== null);

  const present = coverage.filter((c) => c.document).length;
  // every document the LC asks for is here: the big upload zone and the «4 из 4» card would only repeat the list —
  // one «Загрузить документ» button in the list header opens the zone when needed
  const complete = coverage.length > 0 && present === coverage.length && groups.length > 0;
  const [showUpload, setShowUpload] = useState(false);
  const [prevPreset, setPrevPreset] = useState(presetDocType);
  if (prevPreset !== presetDocType) {
    setPrevPreset(presetDocType);
    if (presetDocType !== "auto") setShowUpload(true);
  }
  // open findings of the latest fresh check, per document version — so «Готов» never hides a problem
  const openByDoc = new Map<string, number>();
  const res = detail.latestRun?.status === "done" ? detail.latestRun.result : null;
  for (const f of res?.findings ?? []) {
    if (f.status !== "discrepancy" && f.status !== "needs_review") continue;
    const ids = new Set(
      f.affectedDocumentVersionIds.length
        ? f.affectedDocumentVersionIds
        : f.refs.map((r) => r.documentVersionId).filter((x): x is string => !!x),
    );
    for (const id of ids) openByDoc.set(id, (openByDoc.get(id) ?? 0) + 1);
  }
  const upload = (
    <Card as="section" aria-labelledby="upload-h" className="min-w-0">
      <h2 id="upload-h" className="h3">
        {t("deal.docs.uploadTitle")}
      </h2>
      <p className="mt-1.5 mb-4 text-[0.9rem] text-ink-3">
        {t("deal.docs.uploadHint")}
      </p>
      <UploadPanel
        dealId={deal.id}
        docType={presetDocType}
        label={t("deal.docs.uploadTitle")}
        onUploaded={onChanged}
      />
    </Card>
  );

  return (
    <div className="grid gap-5">
      {complete ? null : coverage.length > 0 ? (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
          {upload}
          <Card as="section" aria-labelledby="cov-h" className="min-w-0">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 id="cov-h" className="h4">
                {t("deal.docs.coverage", { a: present, b: coverage.length })}
              </h2>
              {present === coverage.length ? (
                <span
                  className="grid h-7 w-7 place-items-center rounded-full bg-mint text-white"
                  aria-hidden="true"
                >
                  <Icon name="check" size={14} />
                </span>
              ) : null}
            </div>
            <div className="progress is-lime mb-4 h-2" aria-hidden="true">
              <span
                style={{
                  width: `${Math.round((present / coverage.length) * 100)}%`,
                }}
              />
            </div>
            <ul className="m-0 grid p-0" style={{ listStyle: "none" }}>
              {coverage.map((c) => {
                const build = builderHref(deal.id, c.docType);
                const isMissing = !c.document && missing.includes(c);
                return (
                  <li
                    key={c.id}
                    className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line py-2.5 last:border-b-0 last:pb-0"
                  >
                    <DocTypeIcon
                      docType={c.docType}
                      boxed
                      size={16}
                      className="ico-tile-s"
                    />
                    <span
                      className="min-w-0 flex-1 basis-[9rem] text-[0.92rem] leading-tight font-semibold break-words"
                      title={c.description}
                    >
                      {t(`doctype.${c.docType}`)}
                    </span>
                    {c.document ? (
                      <Link
                        href={`/deals/${encodeURIComponent(deal.id)}/documents/${encodeURIComponent(c.document.id)}`}
                        className="pill pill-ok min-h-10 max-w-full break-all sm:min-h-8 whitespace-normal hover:underline"
                      >
                        <Icon name="check" size={14} />
                        {c.document.label}
                        <span className="sr-only">
                          : {t("deal.required.present")}
                        </span>
                      </Link>
                    ) : isMissing ? (
                      <span className="flex flex-wrap gap-1.5">
                        <Button
                          size="s"
                          icon="upload"
                          onClick={() => onUpload?.(c.docType)}
                          aria-label={`${t("btn.upload")}: ${t(`doctype.${c.docType}`)}`}
                        >
                          {t("btn.upload")}
                        </Button>
                        {build ? (
                          <Button
                            size="s"
                            icon="sparkle"
                            href={build}
                            aria-label={`${t("deal.docs.build")}: ${t(`doctype.${c.docType}`)}`}
                            title={t("deal.docs.build")}
                          >
                            {t("deal.docs.buildShort")}
                          </Button>
                        ) : null}
                      </span>
                    ) : (
                      <span className="pill pill-bad">
                        <span className="dot" aria-hidden="true" />
                        {t("deal.required.missing")}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </Card>
        </div>
      ) : (
        upload
      )}

      <section aria-labelledby="docs-h" className={cx("grid gap-3", !complete && "mt-2")}>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 id="docs-h" className="h3">
              {t("deal.docs.listTitle", { n: groups.length })}
            </h2>
            {complete ? (
              <Badge tone="ok">
                <Icon name="check" size={14} />
                {t("deal.docs.allByLc", { a: present, b: coverage.length })}
              </Badge>
            ) : null}
          </div>
          {complete ? (
            <Button
              size="s"
              icon={showUpload ? "x" : "upload"}
              aria-expanded={showUpload}
              aria-controls="upload-h"
              onClick={() => setShowUpload((v) => !v)}
            >
              {showUpload ? t("btn.close") : t("deal.docs.uploadOne")}
            </Button>
          ) : null}
        </div>
        {complete && showUpload ? upload : null}
        {groups.length === 0 ? (
          <Card>
            <EmptyState
              title={t("deal.docs.empty")}
              text={t("deal.docs.emptyText")}
            />
          </Card>
        ) : (
          <Card pad="none" className="overflow-hidden">
            <ul className="m-0 grid p-0" style={{ listStyle: "none" }}>
              {groups.map((g) => (
                <li
                  key={g.documentKey}
                  className="border-b border-line last:border-b-0"
                >
                  <DocRow
                    dealId={deal.id}
                    group={g}
                    openFindings={openByDoc.get(g.latest.id) ?? 0}
                    aiEnabled={detail.ai.enabled}
                    onNewVersion={() => setNewVersionOf(g)}
                    onDelete={setDeleting}
                  />
                </li>
              ))}
            </ul>
          </Card>
        )}
      </section>

      <Modal
        open={newVersionOf !== null}
        onClose={() => setNewVersionOf(null)}
        title={
          newVersionOf
            ? t("deal.docs.newVersionTitle", {
                label: newVersionOf.latest.label,
                n: newVersionOf.latest.version + 1,
              })
            : ""
        }
      >
        {newVersionOf && (
          <>
            <p className="notice mt-0 mb-4">{t("deal.docs.newVersionHint")}</p>
            <UploadPanel
              dealId={deal.id}
              docType={newVersionOf.latest.docType}
              fixedType
              multiple={false}
              replacesDocumentKey={newVersionOf.documentKey}
              label={t("deal.docs.newVersion")}
              submitLabel={t("deal.docs.newVersionSubmit")}
              onUploaded={() => {
                setNewVersionOf(null);
                onChanged();
              }}
            />
          </>
        )}
      </Modal>

      <DeleteModal
        doc={deleting}
        onClose={() => setDeleting(null)}
        onDeleted={onChanged}
      />
    </div>
  );
}

function ProcessingBadge({ doc }: { doc: DocumentVersion }) {
  const t = useT();
  if (doc.status === "processing" || doc.status === "uploaded")
    return (
      <span className="pill pill-warn" role="status">
        <Spinner size={12} />
        {t(`processing.${doc.status}`)}
      </span>
    );
  if (doc.status === "error")
    return (
      <span className="pill pill-bad">
        <span className="dot" aria-hidden="true" />
        {t("processing.error")}
      </span>
    );
  return (
    <span className="pill pill-ok">
      <span className="dot" aria-hidden="true" />
      {t("processing.ready")}
    </span>
  );
}

function DocRow({
  dealId,
  group,
  openFindings,
  aiEnabled,
  onNewVersion,
  onDelete,
}: {
  dealId: string;
  group: DocGroup;
  openFindings: number;
  /** the AI reads documents on this server: a «текст» extraction then means it fell back */
  aiEnabled: boolean;
  onNewVersion: () => void;
  onDelete: (d: DocumentVersion) => void;
}) {
  const t = useT();
  const d = group.latest;
  const href = `/deals/${encodeURIComponent(dealId)}/documents/${encodeURIComponent(d.id)}`;
  const size = fileSize(d.sizeBytes);
  const when = tashkentParts(d.createdAt);
  const busy = d.status === "processing" || d.status === "uploaded";
  const warning = extractionWarning(d, aiEnabled, t);

  return (
    <div className={cx("p-4 md:px-6 md:py-5", busy && "bg-amber-soft/40")}>
      <div className="flex flex-wrap items-start gap-x-3 gap-y-3 sm:flex-nowrap sm:items-center sm:gap-x-4">
        <DocTypeIcon
          docType={d.docType}
          boxed
          size={20}
          label={t(`doctype.${d.docType}`)}
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
            <Link
              href={href}
              className="-my-2.5 inline-flex min-h-10 items-center font-display text-[1.02rem] leading-tight font-bold tracking-[-0.02em] break-all hover:underline"
            >
              {d.label}
            </Link>
            <span className="rounded-pill bg-ink px-2 py-0.5 font-display text-[0.75rem] font-bold text-lime tabular-nums">
              v{d.version}
            </span>
            <ProcessingBadge doc={d} />
            {openFindings > 0 && d.docType !== "LC" ? (
              <Link
                href={`/deals/${encodeURIComponent(dealId)}?tab=check`}
                className="pill pill-bad min-h-10 hover:underline sm:min-h-8"
              >
                <span className="dot" aria-hidden="true" />
                {t("deal.docs.openFindings", { n: openFindings })}
              </Link>
            ) : null}
            {d.extractor ? (
              <Badge tone={EXTRACTOR_TONE[d.extractor]}>
                {t(`deal.extractor.${d.extractor}`)}
              </Badge>
            ) : null}
          </div>
          {busy ? (
            <div className="mt-2 flex items-center gap-2" aria-hidden="true">
              <Skeleton w="min(18rem, 60%)" h={12} round />
            </div>
          ) : (
            <div className="mt-1 text-[0.85rem] text-ink-3 tabular-nums">
              {t(`doctype.${d.docType}`)} ·{" "}
              <span className="break-all">{d.filename}</span> ·{" "}
              {t(`common.size.${size.unit}`, { n: size.n })}
              {d.pages
                ? ` · ${t("deal.docs.pages", { n: d.pages })}`
                : ""} · {fmtDate(when.day)} {when.time}
            </div>
          )}
          {d.status === "error" && d.statusMessage ? (
            <p
              className="mt-2 mb-0 text-sm font-semibold text-red-ink"
              role="alert"
            >
              {d.statusMessage}
            </p>
          ) : null}
          {warning ? (
            <p className="mt-2 mb-0 flex items-start gap-1.5 text-sm font-semibold text-amber-ink">
              <Icon name="alert" size={15} className="mt-0.5 flex-none" />
              <span className="min-w-0">{warning}</span>
            </p>
          ) : null}
        </div>
        {/* phones: «⋯» and «→» stay on the title line; a row that needs a new version gets its own button row */}
        <div className={cx("flex flex-none items-center gap-1.5 sm:w-auto", openFindings > 0 ? "w-full" : "w-auto")}>
          {d.docType !== "LC_AMENDMENT" && openFindings > 0 ? (
            // shown on the row only where a new version is what fixes an open finding; otherwise it is in «⋯»
            <Button size="s" icon="upload" onClick={onNewVersion} className="flex-1 sm:flex-none">
              {t("deal.docs.newVersion")}
            </Button>
          ) : null}
          <RowMenu
            label={`${t("deal.docs.rowMenu")}: ${d.label}`}
            items={[
              ...(d.docType !== "LC_AMENDMENT" ? [{ icon: "upload" as const, text: t("deal.docs.newVersion"), onClick: onNewVersion }] : []),
              { icon: "download" as const, text: t("btn.download"), href: `/api/documents/${encodeURIComponent(d.id)}/file?download=1` },
              { icon: "trash" as const, text: t("btn.delete"), onClick: () => onDelete(d), danger: true },
            ]}
          />
          <Link
            href={href}
            className="ml-auto grid h-10 w-10 flex-none place-items-center rounded-full border-[1.5px] border-ink bg-paper text-ink transition-[transform,background] hover:-translate-y-0.5 hover:bg-lime sm:ml-0"
            aria-label={`${t("btn.open")}: ${d.label}`}
            title={t("btn.open")}
          >
            <Icon name="arrow-right" size={18} />
          </Link>
        </div>
      </div>

      {group.older.length > 0 && (
        <details className="group mt-3 sm:ml-[62px]">
          <summary className="inline-flex min-h-10 cursor-pointer list-none items-center gap-1.5 rounded-pill text-[0.85rem] font-semibold text-ink-2 hover:text-ink [&::-webkit-details-marker]:hidden">
            <Icon
              name="chevron-down"
              size={16}
              className="transition-transform group-open:rotate-180"
            />
            {t("deal.docs.history", { n: group.older.length })}
          </summary>
          <ul
            className="mt-1 mb-0 grid gap-1 rounded-card bg-bg-2 p-2 sm:p-3"
            style={{ listStyle: "none" }}
          >
            {group.older.map((o) => {
              const w = tashkentParts(o.createdAt);
              return (
                <li
                  key={o.id}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-field px-2 py-1 text-[0.88rem] text-ink-3"
                >
                  <span className="rounded-pill border border-line bg-paper px-2 py-0.5 font-display text-[0.75rem] font-bold text-ink-2">
                    v{o.version}
                  </span>
                  <span className="line-through">{o.label}</span>
                  <span>
                    {t("deal.docs.superseded")} · {fmtDate(w.day)}
                  </span>
                  <span className="ml-auto flex items-center gap-1">
                    <Link
                      href={`/deals/${encodeURIComponent(dealId)}/documents/${encodeURIComponent(o.id)}`}
                      className="inline-flex min-h-10 items-center rounded-pill px-3 font-semibold text-blue hover:bg-paper"
                    >
                      {t("btn.open")}
                    </Link>
                    <button
                      type="button"
                      className="inline-flex min-h-10 items-center rounded-pill px-3 font-semibold text-ink-3 hover:bg-paper hover:text-red-ink"
                      onClick={() => onDelete(o)}
                    >
                      {t("btn.delete")}
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
        </details>
      )}
    </div>
  );
}

/** «⋯» next to a document row: the rare actions (new version, download, delete) — the row itself stays calm. */
function RowMenu({
  label,
  items,
  className,
}: {
  label: string;
  items: Array<{ icon: IconName; text: string; onClick?: () => void; href?: string; danger?: boolean }>;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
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
  return (
    <div className={cx("dropdown", className)} ref={ref}>
      <Button size="s" variant="ghost" iconOnly aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span aria-hidden="true" className="text-lg leading-none font-bold">
          ⋯
        </span>
      </Button>
      {open ? (
        <div className="dropdown-menu" role="menu">
          {items.map((it) =>
            it.href ? (
              <a key={it.text} role="menuitem" className="dropdown-item" href={it.href} download onClick={() => setOpen(false)}>
                <Icon name={it.icon} size={18} />
                {it.text}
              </a>
            ) : (
              <button
                key={it.text}
                type="button"
                role="menuitem"
                className={cx("dropdown-item", it.danger && "text-red-ink")}
                onClick={() => {
                  setOpen(false);
                  it.onClick?.();
                }}
              >
                <Icon name={it.icon} size={18} />
                {it.text}
              </button>
            ),
          )}
        </div>
      ) : null}
    </div>
  );
}

function DeleteModal({
  doc,
  onClose,
  onDeleted,
}: {
  doc: DocumentVersion | null;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const t = useT();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  useFocusFirstField(doc !== null);
  const remove = async () => {
    if (!doc) return;
    setBusy(true);
    try {
      await api(`/api/documents/${encodeURIComponent(doc.id)}`, {
        method: "DELETE",
      });
      toast.success(t("deal.docs.deleted"));
      onClose();
      onDeleted();
    } catch (e) {
      toast.error(t("common.error"), errText(e, ""));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open={doc !== null}
      onClose={onClose}
      title={t("deal.docs.deleteTitle")}
      footer={
        <>
          <Button data-autofocus onClick={onClose}>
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
      {doc && (
        <p className="m-0">
          {t("deal.docs.deleteText", { label: `${doc.label} v${doc.version}` })}
        </p>
      )}
    </Modal>
  );
}
