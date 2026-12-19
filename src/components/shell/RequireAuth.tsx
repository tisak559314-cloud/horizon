"use client";
import { useEffect, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useT } from "@/lib/i18n";
import { PageSkeleton, type PageSkeletonShape } from "@/components/ui/Spinner";
import { useAuth } from "./AuthProvider";

/**
 * Client-side gate: while the session loads shows a page-shaped skeleton; when logged out redirects to /login?next=<current URL>.
 * @example export default function Page() { return <RequireAuth><Deals /></RequireAuth>; }
 */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { status, isLeaving } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const t = useT();

  useEffect(() => {
    // a deliberate logout goes to «/» by itself; asking to log back into this page would hand it to the next person
    if (status !== "anon" || isLeaving()) return;
    const next = pathname + (typeof window !== "undefined" ? window.location.search : "");
    router.replace(`/login?next=${encodeURIComponent(next)}`);
  }, [status, pathname, router, isLeaving]);

  if (status !== "user") return <PageSkeleton label={t("common.loading")} shape={skeletonFor(pathname)} />;
  return <>{children}</>;
}

/** The skeleton takes the shape of the page that is about to appear, so nothing jumps when the session answers. */
export function skeletonFor(pathname: string | null): PageSkeletonShape {
  if (!pathname) return "list";
  if (pathname === "/deals/new") return "form";
  // a deal's tool pages (/deals/<id>/builder, /costs, /chat, /documents, /report) have no overview cards
  if (/^\/deals\/[^/]+\/./.test(pathname)) return "tool";
  if (pathname.startsWith("/deals/")) return "deal";
  if (pathname.startsWith("/notifications") || pathname.startsWith("/settings")) return "narrow";
  return "list";
}
