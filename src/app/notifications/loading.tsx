import { RouteSkeleton } from "@/components/shell/RouteSkeleton";

/** Shown while the route loads on navigation: the same shape as the page (no jump when it appears). */
export default function Loading() {
  return <RouteSkeleton shape="narrow" />;
}
