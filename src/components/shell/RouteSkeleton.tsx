"use client";
import { useT } from "@/lib/i18n";
import { PageSkeleton, type PageSkeletonShape } from "@/components/ui/Spinner";

/** loading.tsx body: the page-shaped skeleton with a translated label (loading files are server components). */
export function RouteSkeleton({ shape }: { shape: PageSkeletonShape }) {
  const t = useT();
  return <PageSkeleton label={t("common.loading")} shape={shape} />;
}
