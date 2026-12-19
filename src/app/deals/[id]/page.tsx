"use client";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, usePathname, useRouter, useSearchParams } from "next/navigation";
import { api, newIdempotencyKey } from "@/lib/api-client";
import { useI18n, useT } from "@/lib/i18n";
import type { CheckRun, DocType, Lang, RoadmapTask } from "@/lib/types";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Spinner";
import { Tabs, type TabItem } from "@/components/ui/Tabs";
import { shippingDocCount } from "@/components/tools/format";
import { useToast } from "@/components/ui/Toast";
import { tashkentToday } from "@/components/ui/utils";
import { RequireAuth } from "@/components/shell/RequireAuth";
import { CheckTab } from "@/components/deal/CheckTab";
import { DealHeader, type DealPrimary } from "@/components/deal/DealHeader";
import { DocumentsTab } from "@/components/deal/DocumentsTab";
import { parseTab, primaryAction, type DealTab, type PrimaryActionId, type ReadinessStepId } from "@/components/deal/helpers";
import { OverviewTab } from "@/components/deal/OverviewTab";
import { Readiness } from "@/components/deal/Readiness";
import { errText, useDeal } from "@/components/deal/useDeal";

/** The readiness step that is the same thing as the header's black action — shown there once, plain here. */
const PRIMARY_STEP: Record<PrimaryActionId, ReadinessStepId | null> = {
  uploadLc: "lc",
  uploadDocs: "docs",
  check: "run",
  toFinding: "open",
  report: null,
};

export default function DealPage() {
  const t = useT();
  return (
    <RequireAuth>
      <Suspense fallback={<DealSkeleton label={t("common.loading")} />}>
        <Workspace />
      </Suspense>
    </RequireAuth>
  );
}

function Workspace() {
  const t = useT();
  const toast = useToast();
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const params = useParams<{ id: string }>();
  const dealId = params.id;
  const { detail, error, loading, reload, setDetail } = useDeal(dealId);
  const askedTab = parseTab(search.get("tab"));
  // «Сверка» is closed until there is an LC — an old ?tab=check link lands on the overview
  const tab: DealTab = askedTab === "check" && detail && !detail.lc ? "overview" : askedTab;
  const [checking, setChecking] = useState(false);
  const [uploadPreset, setUploadPreset] = useState<DocType | "auto">("auto");
  const today = useMemo(() => tashkentToday(), []);
  const subbarRef = useRef<HTMLDivElement>(null);
  /** element id to scroll to once the tab content has rendered (readiness steps, «Загрузить» buttons) */
  const [scrollTarget, setScrollTarget] = useState<{ id: string; n: number } | null>(null);

  useEffect(() => {
    if (!scrollTarget) return;
    let tries = 0;
    let timer = 0;
    const attempt = () => {
      const el = document.getElementById(scrollTarget.id);
      if (el) {
        const root = getComputedStyle(document.documentElement);
        const topbar = parseFloat(root.getPropertyValue("--topbar-h")) || 64;
        const offset = topbar + (subbarRef.current?.offsetHeight ?? 0) + 12;
        const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - offset, behavior: reduce ? "auto" : "smooth" });
        return;
      }
      // the check tab loads its run first — wait for the section to appear (≈ 3 s max)
      if (++tries < 30) timer = window.setTimeout(attempt, 100);
    };
    timer = window.setTimeout(attempt, 30);
    return () => window.clearTimeout(timer);
  }, [scrollTarget]);

  const setTab = useCallback(
    (next: DealTab) => {
      const sp = new URLSearchParams(search.toString());
      if (next === "overview") sp.delete("tab");
      else sp.set("tab", next);
      const q = sp.toString();
      router.replace(q ? `${pathname}?${q}` : pathname, { scroll: false });
    },
    [pathname, router, search],
  );

  const runCheck = useCallback(async () => {
    if (checking) return;
    setChecking(true);
    try {
      const r = await api<{ run: CheckRun }>(`/api/deals/${encodeURIComponent(dealId)}/checks`, {
        method: "POST",
        idempotencyKey: newIdempotencyKey(),
      });
      await reload();
      setTab("check");
      const s = r.run.result?.summary;
      if (r.run.status === "error") toast.error(t("deal.check.failed"), r.run.error ?? undefined);
      else if (s)
        toast.toast({
          title: t("deal.check.doneToast"),
          body: t("deal.check.doneBody", { d: s.discrepancy, r: s.needs_review, ok: s.ok }),
          tone: s.discrepancy ? "warn" : "ok",
        });
    } catch (e) {
      toast.error(t("deal.check.failed"), errText(e, ""));
    } finally {
      setChecking(false);
    }
  }, [checking, dealId, reload, setTab, t, toast]);

  const goTo = useCallback(
    (next: DealTab, id: string) => {
      setTab(next);
      setScrollTarget((p) => ({ id, n: (p?.n ?? 0) + 1 }));
    },
    [setTab],
  );

  const onReadinessStep = useCallback(
    (step: ReadinessStepId) => {
      if (step === "lc") goTo("overview", detail?.lc ? "terms-h" : "lc-upload-h");
      else if (step === "docs") goTo("documents", "cov-h");
      else if (step === "run") void runCheck();
      else if (step === "open") goTo("check", "open-h");
      else goTo("check", "cov2-h");
    },
    [detail?.lc, goTo, runCheck],
  );

  const onTaskUpdated = useCallback(
    (task: RoadmapTask) => setDetail((d) => ({ ...d, tasks: d.tasks.map((x) => (x.id === task.id ? task : x)) })),
    [setDetail],
  );

  if (loading && !detail) return <DealSkeleton label={t("common.loading")} />;
  if (!detail) {
    const notFound = error?.status === 404;
    return (
      <div className="page py-10">
        <EmptyState
          sticker="document"
          title={notFound ? t("deal.notFound") : t("common.error")}
          text={notFound ? t("deal.notFoundText") : error?.message}
          action={
            <>
              <Button href="/deals" icon="arrow-left">
                {t("deal.backToDeals")}
              </Button>
              {!notFound && (
                <Button variant="dark" icon="refresh" onClick={() => void reload()}>
                  {t("btn.retry")}
                </Button>
              )}
            </>
          }
        />
      </div>
    );
  }

  const base = `/deals/${encodeURIComponent(dealId)}`;
  const openCount = detail.latestRun?.result ? detail.latestRun.result.summary.discrepancy + detail.latestRun.result.summary.needs_review : undefined;
  // shipping documents only (the LC is the basis, not a document to present): the same count as the tool tabs, chat and /deals
  const docKeys = shippingDocCount(detail.documents);
  const items: TabItem[] = [
    { id: "overview", label: t("deal.tab.overview") },
    { id: "documents", label: t("deal.tab.documents"), count: docKeys || undefined },
    // no LC → nothing to check against: the tab is greyed out and says why
    { id: "check", label: t("deal.tab.check"), count: openCount || undefined, disabled: !detail.lc, disabledHint: t("deal.roadmap.noLc") },
    { id: "builder", label: t("deal.tab.builder"), href: `${base}/builder`, group: "tools" },
    { id: "costs", label: t("deal.tab.costs"), href: `${base}/costs`, group: "tools" },
    { id: "chat", label: t("deal.tab.chat"), href: `${base}/chat`, group: "tools" },
  ];

  const pa = primaryAction(detail);
  const primary: DealPrimary | null =
    pa === "uploadLc"
      ? null // the «Загрузите аккредитив» card is the action
      : pa === "uploadDocs"
        ? {
            id: pa,
            onClick: () => {
              setUploadPreset("auto");
              goTo("documents", "upload-h");
            },
          }
        : pa === "check"
          ? { id: pa, onClick: () => void runCheck(), loading: checking }
          : pa === "toFinding"
            ? { id: pa, onClick: () => goTo("check", "open-h") }
            : { id: pa, href: `${base}/report/${encodeURIComponent(detail.latestRun!.id)}` };

  return (
    <div className="page pb-12">
      {/* one header on every tab (the tool tabs use the same frame size) — the page does not jump between tabs */}
      <DealHeader detail={detail} primary={primary} onChanged={() => void reload()} />
      <div ref={subbarRef} className="sticky-subbar no-print mb-4 md:mb-6">
        {/* phones: tighter segments and no document count, so «Сверка» with its open-findings badge fits on the
            first screen next to the active tab (the document count is on the «Документы» tab itself) */}
        <Tabs
          label={t("deal.tabs.label")}
          items={items}
          value={tab}
          idPrefix="deal"
          className="max-sm:[&_#deal-tab-documents_.tab-count]:hidden max-sm:[&_.tab]:gap-1.5 max-sm:[&_.tab]:px-2.5"
          onChange={(id) => parseTab(id) === id && setTab(id as DealTab)}
        />
      </div>
      {detail.lc ? <LangNotice dealId={dealId} dealLang={detail.deal.reportLanguage} onChanged={() => void reload()} /> : null}

      <div role="tabpanel" id={`deal-${tab}`} aria-labelledby={`deal-tab-${tab}`}>
        {/* «Готовность к подаче» opens the overview; without an LC every step reads «после LC» — the upload card says it once */}
        {tab === "overview" && detail.lc ? (
          <Readiness detail={detail} onGo={onReadinessStep} primaryStep={PRIMARY_STEP[pa]} className="mb-5" />
        ) : null}
        {tab === "overview" && (
          <OverviewTab
            detail={detail}
            today={today}
            onChanged={() => void reload()}
            onTaskUpdated={onTaskUpdated}
            onUpload={(dt) => {
              setUploadPreset(dt);
              goTo("documents", "upload-h");
            }}
            onOpenCheck={() => goTo("check", "sum-h")}
          />
        )}
        {tab === "documents" && (
          <DocumentsTab
            detail={detail}
            presetDocType={uploadPreset}
            onChanged={() => void reload()}
            onUpload={(dt) => {
              setUploadPreset(dt);
              setScrollTarget((p) => ({ id: "upload-h", n: (p?.n ?? 0) + 1 }));
            }}
          />
        )}
        {tab === "check" && (
          <CheckTab
            detail={detail}
            checking={checking}
            onCheck={() => void runCheck()}
            onUploadDocs={() => {
              setUploadPreset("auto");
              goTo("documents", "upload-h");
            }}
          />
        )}
      </div>
    </div>
  );
}

/**
 * Deadlines, the plan and the check texts are written in the deal's language (it also goes into the report for the
 * bank). When the interface speaks another language, say so once and offer to switch the deal over.
 */
function LangNotice({ dealId, dealLang, onChanged }: { dealId: string; dealLang: Lang; onChanged: () => void }) {
  const { t, lang } = useI18n();
  const toast = useToast();
  const key = `aniq_langnote_${dealId}_${lang}`;
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (window.localStorage.getItem(key)) setHidden(true);
    } catch {
      /* storage unavailable */
    }
  }, [key]);
  if (hidden || lang === dealLang) return null;
  const dismiss = () => {
    setHidden(true);
    try {
      window.localStorage.setItem(key, "1");
    } catch {
      /* storage unavailable */
    }
  };
  const switchLang = async () => {
    setBusy(true);
    try {
      await api(`/api/deals/${encodeURIComponent(dealId)}`, { method: "PATCH", body: { reportLanguage: lang } });
      toast.success(t("deal.langNote.done"), t("deal.langNote.doneBody"));
      onChanged();
    } catch (e) {
      toast.error(t("common.error"), errText(e, ""));
    } finally {
      setBusy(false);
    }
  };
  // one quiet line under the tabs: what language the deal texts are in, and the switch as a text link
  return (
    <div className="no-print mb-4 flex items-center gap-2 text-[0.85rem] text-ink-3 md:-mt-2" role="status">
      <Icon name="globe" size={15} className="flex-none" />
      <p className="m-0 min-w-0 flex-1 leading-snug">
        {t("deal.langNote.short", { lang: t(`deal.langNote.in.${dealLang}`) })}{" "}
        <button
          type="button"
          disabled={busy}
          onClick={() => void switchLang()}
          className="inline-flex min-h-10 items-center rounded-pill align-middle font-semibold text-blue hover:underline disabled:opacity-60"
        >
          {t("deal.langNote.switch")}
        </button>
      </p>
      <button
        type="button"
        onClick={dismiss}
        aria-label={t("deal.langNote.keep")}
        title={t("deal.langNote.keep")}
        className="-mr-2 grid h-10 w-10 flex-none place-items-center rounded-full text-ink-3 hover:bg-bg-2 hover:text-ink"
      >
        <Icon name="x" size={16} />
      </button>
    </div>
  );
}

/** Workspace-shaped placeholder: title, meta line, the readiness strip, tabs and two cards — nothing jumps on load. */
function DealSkeleton({ label }: { label: string }) {
  return (
    <div className="page pb-12" role="status" aria-label={label} aria-busy="true">
      <div className="grid gap-2 pt-4 pb-2 md:pt-6">
        <Skeleton w={120} h={18} round />
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="grid w-full max-w-[36rem] gap-2.5">
            <Skeleton w="75%" h={32} />
            <Skeleton w="55%" h={18} round />
          </div>
          <Skeleton w={220} h={48} round />
        </div>
      </div>
      <div className="mb-4 flex gap-1.5 md:mb-6">
        {[96, 132, 104].map((w, i) => (
          <Skeleton key={i} w={w} h={42} round />
        ))}
      </div>
      <div className="card mb-5 grid gap-3">
        <Skeleton w="30%" h={16} round />
        <div className="grid grid-cols-5 gap-2">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} h={8} round />
          ))}
        </div>
      </div>
      <Skeleton h={200} className="rounded-[2.5rem]" />
      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <Skeleton h={360} className="rounded-[1.75rem]" />
        <Skeleton h={360} className="rounded-[1.75rem]" />
      </div>
    </div>
  );
}
