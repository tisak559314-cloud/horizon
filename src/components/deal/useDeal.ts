"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiClientError } from "@/lib/api-client";
import type { DealDetail } from "@/lib/types";
import { isProcessing } from "./helpers";

const POLL_MS = 2500;

export interface DealState {
  detail: DealDetail | null;
  error: { status: number; message: string } | null;
  loading: boolean;
  /** Re-fetch GET /api/deals/:id (silent: keeps the current data on screen). */
  reload: () => Promise<DealDetail | null>;
  /** Replace the local copy (optimistic updates). */
  setDetail: (fn: (d: DealDetail) => DealDetail) => void;
}

/**
 * Loads DealDetail and polls every 2.5 s while any document is "uploaded"/"processing".
 * Also refreshes when the tab becomes visible again.
 */
export function useDeal(dealId: string): DealState {
  const [detail, setDetailState] = useState<DealDetail | null>(null);
  const [error, setError] = useState<DealState["error"]>(null);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const alive = useRef(true);
  // another deal opened in the same component instance → drop the old data
  const [prevId, setPrevId] = useState(dealId);
  if (prevId !== dealId) {
    setPrevId(dealId);
    setDetailState(null);
    setError(null);
  }
  const loading = loadedFor !== dealId;

  const reload = useCallback(
    (): Promise<DealDetail | null> =>
      api<DealDetail>(`/api/deals/${encodeURIComponent(dealId)}`).then(
        (d) => {
          if (!alive.current) return null;
          setDetailState(d);
          setError(null);
          setLoadedFor(dealId);
          return d;
        },
        (e: unknown) => {
          if (!alive.current) return null;
          const status = e instanceof ApiClientError ? e.status : 0;
          setError({ status, message: e instanceof Error ? e.message : String(e) });
          setLoadedFor(dealId);
          return null;
        },
      ),
    [dealId],
  );

  useEffect(() => {
    alive.current = true;
    void reload();
    return () => {
      alive.current = false;
    };
  }, [reload]);

  const processing = detail ? isProcessing(detail.documents) : false;
  useEffect(() => {
    if (!processing) return;
    const id = window.setInterval(() => void reload(), POLL_MS);
    return () => window.clearInterval(id);
  }, [processing, reload]);

  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === "visible") void reload();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [reload]);

  const setDetail = useCallback((fn: (d: DealDetail) => DealDetail) => {
    setDetailState((d) => (d ? fn(d) : d));
  }, []);

  return { detail, error, loading, reload, setDetail };
}

/** Error message for toasts. */
export function errText(e: unknown, fallback: string): string {
  if (e instanceof ApiClientError) return e.message || fallback;
  if (e instanceof Error) return e.message || fallback;
  return fallback;
}

/**
 * Native <dialog> puts focus on its first button (the close cross). Forms should start in the first field —
 * call this with the modal's `open` flag.
 */
export function useFocusFirstField(open: boolean): void {
  useEffect(() => {
    if (!open) return;
    const id = window.setTimeout(() => {
      const d = document.querySelector("dialog[open]");
      // a confirm dialog marks «Отмена» with data-autofocus; forms focus their first field — never the ×
      const el =
        d?.querySelector<HTMLElement>("[data-autofocus]") ??
        d?.querySelector<HTMLElement>(
          "input:not([type=hidden]):not([type=checkbox]):not([type=file]):not([tabindex='-1']):not([disabled]), select:not([disabled]), textarea:not([disabled])",
        ) ??
        d?.querySelector<HTMLElement>(".modal-body button:not([disabled])");
      el?.focus();
    }, 40);
    return () => window.clearTimeout(id);
  }, [open]);
}
