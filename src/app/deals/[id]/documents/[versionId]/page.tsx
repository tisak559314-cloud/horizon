"use client";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useParams, useRouter } from "next/navigation";
import { api, ApiClientError } from "@/lib/api-client";
import { useT } from "@/lib/i18n";
import type { DealDetail, DocumentVersion, Fact, FactHistoryEntry } from "@/lib/types";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton, Spinner } from "@/components/ui/Spinner";
import { cx } from "@/components/ui/utils";
import { RequireAuth } from "@/components/shell/RequireAuth";
import { Amendments } from "@/components/deal/Amendments";
import { factFlagKey, FactsPanel, type FactFlags } from "@/components/deal/FactsPanel";
import { extractionWarning, isOpen, sortFindings } from "@/components/deal/helpers";
import { LcTermsCard } from "@/components/deal/LcTermsCard";
import { UploadPanel } from "@/components/deal/UploadPanel";
import { errText, useFocusFirstField } from "@/components/deal/useDeal";

interface DocData {
  document: DocumentVersion;
  facts: Fact[];
  history: FactHistoryEntry[];
  text: string[];
}

export default function DocumentViewerPage() {
  return (
    <RequireAuth>
      <Viewer />
    </RequireAuth>
  );
}

function Viewer() {
  const t = useT();
  const params = useParams<{ id: string; versionId: string }>();
  const dealId = params.id;
  const versionId = params.versionId;
  const [data, setData] = useState<DocData | null>(null);
  const [error, setError] = useState<{
    status: number;
    message: string;
  } | null>(null);

  const load = useCallback(
    () =>
      api<DocData>(`/api/documents/${encodeURIComponent(versionId)}`).then(
        (d) => {
          setData(d);
          setError(null);
        },
        (e: unknown) =>
          setError({
            status: e instanceof ApiClientError ? e.status : 0,
            message: errText(e, t("common.error")),
          }),
      ),
    [versionId, t],
  );

  useEffect(() => {
    void load();
  }, [load]);

  // fields of this document that open findings of the latest check point at — marked in the facts table
  const [flags, setFlags] = useState<FactFlags | undefined>(undefined);
  /** open findings of the latest check that concern this version — then a new version is the way to fix them */
  const [openHere, setOpenHere] = useState(0);
  const [newVersion, setNewVersion] = useState(false);
  const router = useRouter();
  useFocusFirstField(newVersion);
  /** the deal: findings for the flags, and for an LC / amendment the terms read from it (they live in the LC record) */
  const [detail, setDetail] = useState<DealDetail | null>(null);
  const loadDetail = useCallback(
    () =>
      api<DealDetail>(`/api/deals/${encodeURIComponent(dealId)}`).then(
        (d) => {
          setDetail(d);
          const res = d.latestRun?.status === "done" ? d.latestRun.result : null;
          const map: FactFlags = new Map();
          const openList = sortFindings(res?.findings ?? []).filter(isOpen);
          setOpenHere(
            openList.filter((f) =>
              (f.affectedDocumentVersionIds.length ? f.affectedDocumentVersionIds : f.refs.map((r) => r.documentVersionId)).includes(versionId),
            ).length,
          );
          openList.forEach((f, i) => {
            for (const r of f.refs) {
              if (r.documentVersionId !== versionId || !r.field) continue;
              const k = factFlagKey(r.field, r.itemKey);
              if (!map.has(k))
                map.set(k, {
                  n: String(i + 1).padStart(2, "0"),
                  href: `/deals/${encodeURIComponent(dealId)}?tab=check`,
                });
            }
          });
          setFlags(map);
        },
        () => undefined,
      ),
    [dealId, versionId],
  );
  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  // keep polling while the document is still being read
  const processing =
    data?.document.status === "processing" ||
    data?.document.status === "uploaded";
  useEffect(() => {
    if (!processing) return;
    const id = window.setInterval(() => void load(), 2500);
    return () => {
      window.clearInterval(id);
      // reading finished (or the page left): the LC terms / amendment now exist in the deal
      void loadDetail();
    };
  }, [processing, load, loadDetail]);

  // phones: one pane at a time — the data to confirm or the original — switched at the top
  const [pane, setPane] = useState<"facts" | "original">("facts");

  const back = {
    href: `/deals/${encodeURIComponent(dealId)}?tab=documents`,
    label: t("deal.viewer.back"),
  };

  if (!data && !error)
    return (
      <div
        className="page pb-12"
        role="status"
        aria-label={t("common.loading")}
        aria-busy="true"
      >
        <div className="grid gap-3 pt-6 pb-6 md:pt-10">
          <Skeleton w={130} h={18} round />
          <Skeleton w="min(22rem, 70%)" h={44} />
          <Skeleton w="min(28rem, 85%)" h={24} round />
        </div>
        <div className="grid gap-5 lg:grid-cols-2">
          <Skeleton h={560} className="rounded-[1.75rem]" />
          <Skeleton h={560} className="rounded-[1.75rem]" />
        </div>
      </div>
    );
  if (!data)
    return (
      <div className="page py-10">
        <EmptyState
          title={
            error?.status === 404
              ? t("deal.viewer.notFound")
              : t("common.error")
          }
          text={error?.status === 404 ? undefined : error?.message}
          action={
            <Button href={back.href} icon="arrow-left">
              {back.label}
            </Button>
          }
        />
      </div>
    );

  const doc = data.document;
  const fileUrl = `/api/documents/${encodeURIComponent(doc.id)}/file`;
  const warning = extractionWarning(doc, detail?.ai.enabled ?? false, t);
  // an LC / amendment has no document facts: its terms live in the LC record — show them, not «не распознаны»
  const isLcDoc = doc.docType === "LC" || doc.docType === "LC_AMENDMENT";
  const lcHere = doc.docType === "LC" && detail?.lc && detail.lc.documentVersionId === doc.id ? detail.lc : null;
  const amendHere = doc.docType === "LC_AMENDMENT" ? (detail?.amendments.find((a) => a.documentVersionId === doc.id) ?? null) : null;
  const acceptedAmendments = detail?.amendments.filter((a) => a.status === "accepted").length ?? 0;

  return (
    <div className="page pb-12">
      <PageHeader
        back={back}
        title={
          <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="break-all">{doc.label}</span>
            <span className="rounded-pill bg-ink px-2.5 py-1 align-middle font-display text-[0.45em] leading-none font-bold tracking-normal text-lime tabular-nums">
              v{doc.version}
            </span>
          </span>
        }
        actions={
          <>
            {/* phones: the download is an icon — both actions fit on one line */}
            <a
              className="btn btn-white btn-s max-sm:w-10 max-sm:px-0"
              href={`${fileUrl}?download=1`}
              download
              aria-label={t("btn.download")}
              title={t("btn.download")}
            >
              <Icon name="download" size={16} />
              <span className="max-sm:hidden">{t("btn.download")}</span>
            </a>
            {!doc.superseded && doc.docType !== "LC_AMENDMENT" ? (
              // the way to fix an open finding: black when this document has one, outlined otherwise
              <Button size="s" variant={openHere > 0 ? "dark" : "white"} icon="upload" onClick={() => setNewVersion(true)}>
                {t("deal.viewer.newVersion")}
              </Button>
            ) : null}
          </>
        }
        meta={
          <>
            <Badge>{t(`doctype.${doc.docType}`)}</Badge>
            {doc.superseded ? (
              <Badge tone="warn">{t("deal.docs.superseded")}</Badge>
            ) : (
              <Badge tone="lime">{t("deal.viewer.current")}</Badge>
            )}
            {doc.extractor ? (
              <Badge>{t(`deal.extractor.${doc.extractor}`)}</Badge>
            ) : null}
            {doc.pages ? (
              <Badge>{t("deal.docs.pages", { n: doc.pages })}</Badge>
            ) : null}
            <span className="text-sm break-all text-ink-3">{doc.filename}</span>
          </>
        }
      />

      {processing && (
        <div className="notice mb-5 items-center" role="status">
          <Spinner size={18} />
          <span>{t("deal.viewer.processing")}</span>
        </div>
      )}
      {doc.status === "error" && (
        <div className="notice notice-bad mb-5" role="alert">
          <Icon name="alert" size={18} className="mt-0.5 flex-none" />
          <span>{doc.statusMessage ?? t("processing.error")}</span>
        </div>
      )}
      {warning ? (
        // read, but not as it should have been (e.g. the AI failed and the text layer was used): say so here
        <div className="notice notice-warn mb-5" role="status">
          <Icon name="alert" size={18} className="mt-0.5 flex-none" />
          <span>{warning}</span>
        </div>
      ) : null}

      {/* phones: a two-way switch at the top — «Данные» (to confirm) or «Оригинал» (file or text) */}
      <div className="sticky-subbar -mt-1 mb-3 lg:hidden">
        <div className="grid grid-cols-2 gap-1 rounded-pill border border-line bg-paper p-1" role="tablist" aria-label={t("deal.viewer.facts")}>
          {(["facts", "original"] as const).map((k) => {
            const on = pane === k;
            const problems = k === "facts" ? data.facts.filter((f) => f.status === "unreadable" || f.status === "missing").length : 0;
            return (
              <button
                key={k}
                type="button"
                role="tab"
                id={`vpane-tab-${k}`}
                aria-selected={on}
                aria-controls={`vpane-${k}`}
                onClick={() => {
                  setPane(k);
                  window.scrollTo({ top: 0 });
                }}
                className={cx(
                  "inline-flex min-h-11 items-center justify-center gap-2 rounded-pill px-3 font-display text-[0.8rem] font-bold tracking-[0.02em] uppercase transition-colors",
                  on ? "bg-ink text-white" : "text-ink-2 hover:text-ink",
                )}
              >
                <Icon name={k === "facts" ? "list" : "file"} size={16} className="flex-none" />
                {k === "facts" ? t("deal.viewer.tabData") : t("deal.viewer.original")}
                {problems > 0 ? (
                  <span className="grid h-5 min-w-5 place-items-center rounded-pill bg-amber px-1.5 text-[0.75rem] text-ink tabular-nums">{problems}</span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.08fr)]">
        <Card
          pad="none"
          as="section"
          id="vpane-original"
          className={cx("overflow-hidden lg:sticky lg:top-[calc(var(--topbar-h)+12px)]", pane !== "original" && "max-lg:hidden")}
          aria-label={t("deal.viewer.original")}
        >
          <Original doc={doc} fileUrl={fileUrl} text={data.text} />
        </Card>
        {isLcDoc && (lcHere || amendHere) ? (
          <div id="vpane-facts" className={cx("grid gap-3", pane !== "facts" && "max-lg:hidden")}>
            {lcHere ? (
              <>
                {/* the terms as read from this LC (amendments are not mixed in — the original is on the left) */}
                <LcTermsCard dealId={dealId} lc={lcHere} terms={lcHere.terms} amendments={[]} onChanged={() => void loadDetail()} />
                {acceptedAmendments > 0 ? (
                  <p className="m-0 flex items-start gap-2 px-1 text-[0.85rem] text-ink-3">
                    <Icon name="info" size={14} className="mt-0.5 flex-none" />
                    <span>
                      {t("deal.viewer.lcAmended", { n: acceptedAmendments })}{" "}
                      <a className="font-semibold text-blue hover:underline" href={`/deals/${encodeURIComponent(dealId)}`}>
                        {t("deal.viewer.lcOpenOverview")}
                      </a>
                    </span>
                  </p>
                ) : null}
              </>
            ) : amendHere ? (
              <Amendments amendments={[amendHere]} onChanged={() => void loadDetail()} />
            ) : null}
          </div>
        ) : isLcDoc ? (
          <Card as="section" id="vpane-facts" aria-labelledby="facts-h" className={cx(pane !== "facts" && "max-lg:hidden")}>
            <h2 id="facts-h" className="h3">
              {t("deal.terms.title")}
            </h2>
            {processing || !detail ? (
              <div className="mt-4 grid gap-2" aria-hidden="true">
                {[0, 1, 2, 3].map((i) => (
                  <Skeleton key={i} h={44} className="rounded-[0.75rem]" />
                ))}
              </div>
            ) : (
              // an older LC version (its terms were replaced by a newer one) or nothing could be read
              <p className="mt-2 mb-0 text-[0.92rem] text-ink-2">
                {doc.superseded ? t("deal.viewer.lcOld") : t("deal.viewer.lcElsewhere")}{" "}
                <a className="font-semibold text-blue hover:underline" href={`/deals/${encodeURIComponent(dealId)}`}>
                  {t("deal.viewer.lcOpenOverview")}
                </a>
              </p>
            )}
          </Card>
        ) : (
        <Card as="section" id="vpane-facts" aria-labelledby="facts-h" className={cx(pane !== "facts" && "max-lg:hidden")}>
          <h2 id="facts-h" className="h3">
            {t("deal.viewer.facts")}
          </h2>
          <p className="mt-1.5 mb-4 text-[0.9rem] text-ink-3">
            {t("deal.viewer.factsHint")}
          </p>
          {processing && data.facts.length === 0 ? (
            <div className="grid gap-2" aria-hidden="true">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <Skeleton key={i} h={52} className="rounded-[0.75rem]" />
              ))}
            </div>
          ) : (
            <FactsPanel
              flags={flags}
              facts={data.facts}
              history={data.history}
              onFactUpdated={(f, h) =>
                setData((d) =>
                  d
                    ? {
                        ...d,
                        facts: d.facts.map((x) => (x.id === f.id ? f : x)),
                        history: [
                          ...d.history.filter((x) => x.factId !== f.id),
                          ...h,
                        ],
                      }
                    : d,
                )
              }
            />
          )}
          <p className="mt-5 mb-0 flex items-start gap-2 text-[0.8rem] text-ink-3">
            <Icon name="info" size={14} className="mt-0.5 flex-none" />
            {t("deal.viewer.wrongDoc")}
          </p>
        </Card>
        )}
      </div>

      <Modal
        open={newVersion}
        onClose={() => setNewVersion(false)}
        title={t("deal.docs.newVersionTitle", { label: doc.label, n: doc.version + 1 })}
      >
        {newVersion ? (
          <>
            <p className="notice mt-0 mb-4">{t("deal.docs.newVersionHint")}</p>
            <UploadPanel
              dealId={dealId}
              docType={doc.docType}
              fixedType
              multiple={false}
              replacesDocumentKey={doc.documentKey}
              label={t("deal.docs.newVersion")}
              submitLabel={t("deal.docs.newVersionSubmit")}
              onUploaded={() => {
                setNewVersion(false);
                router.push(`/deals/${encodeURIComponent(dealId)}?tab=documents`);
              }}
            />
          </>
        ) : null}
      </Modal>
    </div>
  );
}

const noop = () => () => {};

function Original({
  doc,
  fileUrl,
  text,
}: {
  doc: DocumentVersion;
  fileUrl: string;
  text: string[];
}) {
  const t = useT();
  const mime = doc.mimeType.toLowerCase();
  const isPdf = mime === "application/pdf";
  const isImage = mime.startsWith("image/");
  const isText = mime.startsWith("text/");
  const canPreview = isPdf || isImage || isText;
  // browsers without a built-in PDF viewer (some phones, headless) get the text layer instead of an empty frame
  const pdfViewer = useSyncExternalStore(
    noop,
    () =>
      (navigator as Navigator & { pdfViewerEnabled?: boolean })
        .pdfViewerEnabled !== false,
    () => true,
  );
  const [choice, setChoice] = useState<"file" | "text" | null>(null);
  const fileShown =
    canPreview &&
    (choice ?? (isPdf && !pdfViewer && text.length > 0 ? "text" : "file")) ===
      "file";
  // desktop: the frame fills the screen beside the facts; phones: below the sticky switch
  const frameH = "max(26rem, calc(100dvh - var(--topbar-h) - 170px))";

  /** No built-in PDF viewer: say so once and offer the two ways that always work. */
  const noPdf = (
    <div className="grid justify-items-center gap-3 px-6 py-12 text-center">
      <span className="grid h-14 w-14 place-items-center rounded-card border-[1.5px] border-ink bg-bg-2" aria-hidden="true">
        <Icon name="file" size={26} />
      </span>
      <p className="m-0 max-w-[24rem] text-[0.92rem] text-ink-2">{t("deal.viewer.noPdf")}</p>
      <div className="btn-row justify-center">
        <a className="btn btn-white btn-s" href={fileUrl} target="_blank" rel="noopener">
          <Icon name="external" size={16} />
          {t("btn.open")}
        </a>
        <a className="btn btn-white btn-s" href={`${fileUrl}?download=1`} download>
          <Icon name="download" size={16} />
          {t("btn.download")}
        </a>
      </div>
    </div>
  );

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5 md:px-5">
        <span className="font-display text-[0.92rem] font-bold max-lg:sr-only">
          {t("deal.viewer.original")}
        </span>
        {text.length > 0 && canPreview && (
          <div
            className="grid grid-cols-2 gap-1 rounded-pill bg-bg-2 p-1 max-lg:w-full lg:flex"
            role="group"
            aria-label={t("deal.viewer.original")}
          >
            {(["file", "text"] as const).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={(k === "file") === fileShown}
                onClick={() => setChoice(k)}
                className={cx(
                  "inline-flex min-h-10 items-center justify-center gap-1.5 rounded-pill px-3.5 text-[0.82rem] font-semibold transition-colors",
                  (k === "file") === fileShown
                    ? "bg-ink text-white"
                    : "text-ink-2 hover:text-ink",
                )}
              >
                <Icon name={k === "file" ? "file" : "list"} size={14} className="flex-none" />
                {k === "file"
                  ? t("deal.viewer.showFile")
                  : t("deal.viewer.showText")}
              </button>
            ))}
          </div>
        )}
      </div>
      {!fileShown ? (
        text.length > 0 ? (
          <div className="grid max-h-[65vh] gap-4 overflow-auto p-4 md:p-5 lg:max-h-[calc(100dvh-var(--topbar-h)-170px)]">
            {text.map((p, i) => (
              <section key={i}>
                <div className="mb-1.5 text-[0.75rem] font-semibold tracking-wide text-ink-3 uppercase">
                  {t("deal.check.page", { n: i + 1 })}
                </div>
                <pre className="m-0 rounded-field border border-line bg-bg-2 p-3.5 font-mono text-[0.78rem] leading-relaxed break-words whitespace-pre-wrap">
                  {p}
                </pre>
              </section>
            ))}
          </div>
        ) : (
          <p className="m-0 p-6 text-ink-3">{t("deal.viewer.noPreview")}</p>
        )
      ) : isImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={fileUrl}
          alt={doc.label}
          className="block h-auto w-full bg-bg-2"
        />
      ) : isPdf ? (
        pdfViewer ? (
          <object
            data={fileUrl}
            type="application/pdf"
            className="block w-full bg-bg-2"
            style={{ height: frameH }}
            aria-label={doc.label}
          >
            {noPdf}
          </object>
        ) : (
          noPdf
        )
      ) : (
        <iframe
          src={fileUrl}
          title={doc.label}
          className="block w-full border-0 bg-white"
          style={{ height: frameH }}
          sandbox=""
        />
      )}
    </div>
  );
}
