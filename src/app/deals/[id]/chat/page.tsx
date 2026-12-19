import { pageMetadata } from "@/components/shell/meta";
import { RequireAuth } from "@/components/shell/RequireAuth";
import { DealChat } from "@/components/tools/DealChat";

// translated per the aniq_lang cookie
export const generateMetadata = () => pageMetadata("meta.chat");

export default async function ChatPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <RequireAuth>
      <DealChat dealId={id} />
    </RequireAuth>
  );
}
