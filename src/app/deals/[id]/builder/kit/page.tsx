import { pageMetadata } from "@/components/shell/meta";
import { RequireAuth } from "@/components/shell/RequireAuth";
import { KitPrint } from "@/components/tools/KitPrint";

// translated per the aniq_lang cookie
export const generateMetadata = () => pageMetadata("meta.kit");

export default async function KitPrintPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ids?: string | string[] }> }) {
  const { id } = await params;
  const { ids } = await searchParams;
  const list = (Array.isArray(ids) ? ids.join(",") : (ids ?? "")).split(",").map((s) => s.trim()).filter(Boolean).slice(0, 12);
  return (
    <RequireAuth>
      <KitPrint dealId={id} ids={list} />
    </RequireAuth>
  );
}
