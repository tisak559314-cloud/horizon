"use client";
import { useT } from "@/lib/i18n";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { useAuth } from "@/components/shell/AuthProvider";

/**
 * Unknown URL: the app's own 404 (inside the shell, translated) instead of the stock English page.
 * One black action: logged-in users go back to their deals, visitors to the landing.
 */
export default function NotFound() {
  const t = useT();
  const { status } = useAuth();
  const user = status === "user";
  return (
    <div className="page-narrow grid min-h-[56vh] content-center pb-16 pt-6">
      <div className="card">
        <EmptyState
          sticker="document"
          title={
            <>
              <span className="mb-2 block font-sans text-sm font-bold uppercase tracking-[0.08em] text-ink-3">{t("nf.code")}</span>
              {t("nf.title")}
            </>
          }
          text={t("nf.text")}
          action={
            // a logged-in visitor's home is /deals (the landing redirects there), so one button is enough
            <Button href={user ? "/deals" : "/"} variant="dark" arrow>
              {user ? t("nf.toDeals") : t("nf.home")}
            </Button>
          }
        />
      </div>
    </div>
  );
}
