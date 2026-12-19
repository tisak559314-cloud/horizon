"use client";
import { useCallback, useEffect, useState } from "react";
import { api, ApiClientError } from "@/lib/api-client";
import type { DealDetail } from "@/lib/types";

export interface DealState {
  data: DealDetail | null;
  /** Error message (network / server). */
  error: string | null;
  /** 404 — deal does not exist or belongs to another org. */
  notFound: boolean;
  loading: boolean;
  reload: () => Promise<void>;
}

/** Loads GET /api/deals/:id (DealDetail) for the tools pages. */
export function useDeal(dealId: string): DealState {
  const [data, setData] = useState<DealDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(
    () =>
      api<DealDetail>(`/api/deals/${encodeURIComponent(dealId)}`).then(
        (d) => {
          setData(d);
          setError(null);
          setNotFound(false);
          setLoading(false);
        },
        (e: unknown) => {
          if (e instanceof ApiClientError && e.status === 404) setNotFound(true);
          else setError(e instanceof Error ? e.message : String(e));
          setLoading(false);
        },
      ),
    [dealId],
  );

  useEffect(() => {
    void reload();
  }, [reload]);

  return { data, error, notFound, loading, reload };
}
