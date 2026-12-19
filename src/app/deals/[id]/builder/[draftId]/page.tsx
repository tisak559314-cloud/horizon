import { pageMetadata } from "@/components/shell/meta";
import { RequireAuth } from "@/components/shell/RequireAuth";
import { DraftPrint } from "@/components/tools/DraftPrint";

// translated per the aniq_lang cookie
export const generateMetadata = () => pageMetadata("meta.draft");

export default async function DraftPrintPage({ params }: { params: Promise<{ id: string; draftId: string }> }) {
  const { id, draftId } = await params;
  return (
    <RequireAuth>
      <DraftPrint dealId={id} draftId={draftId} />
    </RequireAuth>
  );
}
