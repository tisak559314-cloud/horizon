import { Suspense } from "react";
import { MAX_UPLOAD_BYTES } from "@/lib/server/services/documents";
import { pageMetadata } from "@/components/shell/meta";
import { NewDealForm } from "./NewDealForm";

export const generateMetadata = () => pageMetadata("meta.newDeal");

export default function NewDealPage() {
  // the upload limit is read from the server config, so the hint («до 20 МБ») and the client check match the API
  const maxMb = Math.floor(MAX_UPLOAD_BYTES / (1024 * 1024));
  // NewDealForm reads ?mode= via useSearchParams → needs a Suspense boundary.
  return (
    <Suspense fallback={null}>
      <NewDealForm maxMb={maxMb} />
    </Suspense>
  );
}
