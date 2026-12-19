import type { Metadata } from "next";
import { RequireAuth } from "@/components/shell/RequireAuth";
import { DraftPrint } from "@/components/tools/DraftPrint";

export const metadata: Metadata = { title: "Черновик документа" };

export default async function DraftPrintPage({ params }: { params: Promise<{ id: string; draftId: string }> }) {
  const { id, draftId } = await params;
  return (
    <RequireAuth>
      <DraftPrint dealId={id} draftId={draftId} />
    </RequireAuth>
  );
}
