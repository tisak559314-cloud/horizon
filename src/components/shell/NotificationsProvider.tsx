"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api } from "@/lib/api-client";
import type { AppNotification } from "@/lib/types";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "./AuthProvider";

const POLL_MS = 60_000;

export interface NotificationsState {
  items: AppNotification[];
  unread: number;
  loaded: boolean;
  refresh: () => Promise<void>;
  markRead: (ids: string[]) => Promise<void>;
  markAllRead: () => Promise<void>;
  /** POST /api/notifications/check — runs the reminder scheduler now; returns how many were created. */
  checkNow: () => Promise<number>;
}

const Ctx = createContext<NotificationsState | null>(null);

/**
 * In-app notifications: GET /api/notifications polled every 60 s (and on tab focus) while logged in.
 * New unread notifications that arrive after the first load are also shown as a toast.
 */
export function NotificationsProvider({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const { toast } = useToast();
  const [items, setItems] = useState<AppNotification[]>([]);
  const [unread, setUnread] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const known = useRef<Set<string> | null>(null);

  const refresh = useCallback(
    (): Promise<void> =>
      api<{ notifications: AppNotification[]; unread: number }>("/api/notifications").then(
        (r) => {
          const list = [...(r.notifications ?? [])].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
          if (known.current) {
            const fresh = list.filter((n) => !n.read && !known.current!.has(n.id));
            if (fresh.length === 1)
              toast({
                title: fresh[0].title,
                body: fresh[0].body,
                tone: fresh[0].severity === "critical" ? "error" : fresh[0].severity === "warning" ? "warn" : "info",
              });
            else if (fresh.length > 1) toast({ title: fresh[0].title, body: `+${fresh.length - 1}`, tone: "warn" });
          }
          known.current = new Set(list.map((n) => n.id));
          setItems(list);
          setUnread(typeof r.unread === "number" ? r.unread : list.filter((n) => !n.read).length);
          setLoaded(true);
        },
        () => {
          /* offline or logged out: keep the last state */
        },
      ),
    [toast],
  );

  useEffect(() => {
    known.current = null;
    if (status !== "user") return;
    void refresh();
    const id = window.setInterval(() => void refresh(), POLL_MS);
    const onFocus = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [status, refresh]);

  const markRead = useCallback(
    async (ids: string[]) => {
      if (!ids.length) return;
      setItems((xs) => xs.map((n) => (ids.includes(n.id) ? { ...n, read: true } : n)));
      setUnread((u) => Math.max(0, u - ids.length));
      try {
        await api("/api/notifications/read", { method: "POST", body: { ids } });
      } catch {
        void refresh();
      }
    },
    [refresh],
  );

  const markAllRead = useCallback(async () => {
    setItems((xs) => xs.map((n) => ({ ...n, read: true })));
    setUnread(0);
    try {
      await api("/api/notifications/read", { method: "POST", body: { all: true } });
    } catch {
      void refresh();
    }
  }, [refresh]);

  const checkNow = useCallback(async () => {
    const r = await api<{ created: number }>("/api/notifications/check", { method: "POST" });
    // don't toast what the user just asked for — the page shows the count
    known.current = null;
    await refresh();
    return r.created ?? 0;
  }, [refresh]);

  // After logout the last user's data is hidden immediately (and replaced on the next login's first fetch).
  const isUser = status === "user";
  const value = useMemo(
    () => ({ items: isUser ? items : [], unread: isUser ? unread : 0, loaded: isUser && loaded, refresh, markRead, markAllRead, checkNow }),
    [isUser, items, unread, loaded, refresh, markRead, markAllRead, checkNow],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useNotifications(): NotificationsState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useNotifications must be used inside <NotificationsProvider>");
  return v;
}

/** Link target for a notification: its url, else the deal page, else the notification center. */
export function notificationHref(n: Pick<AppNotification, "url" | "dealId">): string {
  if (n.url && n.url.startsWith("/") && !n.url.startsWith("//")) return n.url;
  if (n.dealId) return `/deals/${n.dealId}`;
  return "/notifications";
}
