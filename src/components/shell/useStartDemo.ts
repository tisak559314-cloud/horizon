"use client";
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { api } from "@/lib/api-client";
import type { Deal, DealMode } from "@/lib/types";
import { useT } from "@/lib/i18n";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "./AuthProvider";

/**
 * Opens a demo deal: logs into the demo account when needed, POST /api/deals/demo {kind}, then goes to /deals/[id].
 * @returns start(kind) and the kind currently starting (for button spinners).
 */
export function useStartDemo() {
  const router = useRouter();
  const t = useT();
  const { status, demoLogin } = useAuth();
  const { error } = useToast();
  const [busy, setBusy] = useState<DealMode | null>(null);

  const start = useCallback(
    async (kind: DealMode) => {
      setBusy(kind);
      try {
        if (status !== "user") await demoLogin();
        const r = await api<{ deal: Deal }>("/api/deals/demo", { method: "POST", body: { kind } });
        router.push(`/deals/${r.deal.id}`);
      } catch (e) {
        error(t("demo.error"), e instanceof Error ? e.message : undefined);
        setBusy(null);
      }
    },
    [status, demoLogin, router, error, t],
  );

  return { start, busy };
}
