import { Suspense } from "react";
import { pageMetadata } from "@/components/shell/meta";
import { DealsList } from "./DealsList";

export const generateMetadata = () => pageMetadata("meta.deals");

export default function DealsPage() {
  // DealsList reads the ?mode= filter via useSearchParams → needs a Suspense boundary
  return (
    <Suspense fallback={null}>
      <DealsList />
    </Suspense>
  );
}
