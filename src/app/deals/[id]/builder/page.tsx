import type { Metadata } from "next";
import { RequireAuth } from "@/components/shell/RequireAuth";
import { DocumentBuilder } from "@/components/tools/DocumentBuilder";
import { parseBuilderParam } from "@/components/tools/builder";

export const metadata: Metadata = { title: "Конструктор документов" };

/** ?type=<DraftDocType> opens step 2 for that document; ?type=SET opens «Собрать весь комплект». */
export default async function BuilderPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  const start = parseBuilderParam(sp.type);
  return (
    <RequireAuth>
      <DocumentBuilder key={start ?? "choose"} dealId={id} start={start} />
    </RequireAuth>
  );
}
