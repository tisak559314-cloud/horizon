import { pageMetadata } from "@/components/shell/meta";
import { RequireAuth } from "@/components/shell/RequireAuth";
import { DealCosts } from "@/components/tools/DealCosts";

// translated per the aniq_lang cookie
export const generateMetadata = () => pageMetadata("meta.costs");

export default async function CostsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <RequireAuth>
      <DealCosts dealId={id} />
    </RequireAuth>
  );
}
