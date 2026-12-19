import type { Metadata } from "next";
import { RequireAuth } from "@/components/shell/RequireAuth";
import { DealCosts } from "@/components/tools/DealCosts";

export const metadata: Metadata = { title: "Сколько стоит задержка" };

export default async function CostsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <RequireAuth>
      <DealCosts dealId={id} />
    </RequireAuth>
  );
}
