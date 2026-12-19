import type { Metadata } from "next";
import { RequireAuth } from "@/components/shell/RequireAuth";
import { DealChat } from "@/components/tools/DealChat";

export const metadata: Metadata = { title: "ИИ-чат по сделке" };

export default async function ChatPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <RequireAuth>
      <DealChat dealId={id} />
    </RequireAuth>
  );
}
