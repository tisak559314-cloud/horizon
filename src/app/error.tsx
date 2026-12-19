"use client";
import { useEffect } from "react";
import { useT } from "@/lib/i18n";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { useAuth } from "@/components/shell/AuthProvider";

/**
 * Error boundary for every page under the root layout: the shell (top bar, bottom bar) stays, the broken page
 * is replaced by one calm card. One black action — try again; the way back is the white one.
 */
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  const t = useT();
  const { status } = useAuth();
  const digest = error && typeof error === "object" && "digest" in error ? String((error as { digest?: unknown }).digest ?? "") : "";

  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="page-narrow grid min-h-[56vh] content-center pb-16 pt-6">
      <div className="card" role="alert">
        <EmptyState
          sticker="stamp"
          title={
            <>
              <span className="mb-2 block font-sans text-sm font-bold uppercase tracking-[0.08em] text-ink-3">{t("err.code")}</span>
              {t("err.title")}
            </>
          }
          text={
            <>
              {t("err.text")}
              {digest ? <span className="mt-2 block text-sm text-ink-3 tabular-nums">{t("err.ref", { d: digest })}</span> : null}
            </>
          }
          action={
            <>
              <Button variant="dark" icon="refresh" onClick={() => retry()}>
                {t("btn.retry")}
              </Button>
              <Button href={status === "user" ? "/deals" : "/"}>{status === "user" ? t("nf.toDeals") : t("nf.home")}</Button>
            </>
          }
        />
      </div>
    </div>
  );
}
