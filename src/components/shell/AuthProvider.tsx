"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { api, onSessionExpired } from "@/lib/api-client";
import { useI18n } from "@/lib/i18n";
import type { Org, User, UserSettings } from "@/lib/types";
import { forgetPushOnServer } from "./push";

/** Demo account seeded by the backend (spec: fictional Azam Textile LLC). */
export const DEMO_CREDENTIALS = { email: "demo@aniq.uz", password: "demo12345" } as const;

export type AuthStatus = "loading" | "anon" | "user";

export interface RegisterInput {
  email: string;
  password: string;
  name: string;
  orgName: string;
}

export interface AuthState {
  status: AuthStatus;
  user: User | null;
  org: Org | null;
  settings: UserSettings | null;
  /** Re-read GET /api/auth/me. */
  refresh: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  /** Logs into the demo account demo@aniq.uz. */
  demoLogin: () => Promise<void>;
  register: (input: RegisterInput) => Promise<void>;
  /** Ends the session and goes to the landing page «/» (a deliberate exit: the auth gate does not ask to log in again). */
  logout: () => Promise<void>;
  /** True between a deliberate logout and the arrival on «/» — RequireAuth must not redirect to /login?next=… then. */
  isLeaving: () => boolean;
  /** Replace settings locally after PATCH /api/settings. */
  setSettings: (s: UserSettings) => void;
}

interface MeResponse {
  user: User;
  org: Org;
  settings: UserSettings;
}

const Ctx = createContext<AuthState | null>(null);

/**
 * Session state from GET /api/auth/me. Mounted once in app/layout.tsx.
 * Applies the saved UI language from the server when the browser has none stored.
 * @param sessionHint the session cookie was present on the first request (read on the server; the cookie is httpOnly).
 *   Without it the visitor is anonymous for sure, so the probe is skipped — no 401 in the console on public pages.
 */
export function AuthProvider({ children, sessionHint = true }: { children: ReactNode; sessionHint?: boolean }) {
  const { setLang } = useI18n();
  const router = useRouter();
  const pathname = usePathname();
  const leaving = useRef(false);
  const statusRef = useRef<AuthStatus>("loading");
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [user, setUser] = useState<User | null>(null);
  const [org, setOrg] = useState<Org | null>(null);
  const [settings, setSettingsState] = useState<UserSettings | null>(null);
  const langApplied = useRef(false);

  const apply = useCallback(
    (me: MeResponse | null) => {
      statusRef.current = me ? "user" : "anon";
      if (me) leaving.current = false;
      if (!me) {
        setUser(null);
        setOrg(null);
        setSettingsState(null);
        setStatus("anon");
        return;
      }
      setUser(me.user);
      setOrg(me.org);
      setSettingsState(me.settings);
      setStatus("user");
      if (!langApplied.current && me.settings?.lang) {
        langApplied.current = true;
        let stored: string | null = null;
        try {
          stored = window.localStorage.getItem("aniq_lang");
        } catch {
          /* ignore */
        }
        if (!stored) setLang(me.settings.lang);
      }
    },
    [setLang],
  );

  /** Any failure (401, offline) is treated as logged out. */
  const fetchMe = useCallback(
    () =>
      api<MeResponse>("/api/auth/me").then(
        (me) => me,
        () => null,
      ),
    [],
  );

  const refresh = useCallback(async () => {
    apply(await fetchMe());
  }, [apply, fetchMe]);

  useEffect(() => {
    let alive = true;
    // no session cookie on the first request → nothing to ask the server (a logged-in tab reaches here only via login())
    (sessionHint ? fetchMe() : Promise.resolve(null)).then((me) => {
      if (alive) apply(me);
    });
    return () => {
      alive = false;
    };
    // sessionHint is the first request's cookie state: read once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apply, fetchMe]);

  // a 401 from any data call (session ended in another tab, expired, cookie removed) → logged out here too;
  // RequireAuth then sends the user to /login?next=<this page> instead of the page painting «Требуется вход»
  useEffect(
    () =>
      onSessionExpired(() => {
        if (statusRef.current === "user" && !leaving.current) apply(null);
      }),
    [apply],
  );

  // the deliberate exit has landed on «/»: from now on an anonymous visit to a gated page asks to log in again
  useEffect(() => {
    if (pathname === "/") leaving.current = false;
  }, [pathname]);

  const login = useCallback(
    async (email: string, password: string) => {
      await api<{ user: User }>("/api/auth/login", { method: "POST", body: { email, password } });
      await refresh();
    },
    [refresh],
  );

  const demoLogin = useCallback(() => login(DEMO_CREDENTIALS.email, DEMO_CREDENTIALS.password), [login]);

  const register = useCallback(
    async (input: RegisterInput) => {
      await api<{ user: User }>("/api/auth/register", { method: "POST", body: input });
      await refresh();
    },
    [refresh],
  );

  const logout = useCallback(async () => {
    // set before the state changes: the gate around the current page sees «anon» and must not redirect to /login?next=…
    leaving.current = true;
    try {
      // while the session still exists: this browser stops getting this account's pushes
      await forgetPushOnServer();
      await api("/api/auth/logout", { method: "POST" });
    } finally {
      langApplied.current = false;
      apply(null);
      router.replace("/");
    }
  }, [apply, router]);

  const isLeaving = useCallback(() => leaving.current, []);

  const value = useMemo<AuthState>(
    () => ({ status, user, org, settings, refresh, login, demoLogin, register, logout, isLeaving, setSettings: setSettingsState }),
    [status, user, org, settings, refresh, login, demoLogin, register, logout, isLeaving],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** @example const { status, user, logout } = useAuth(); */
export function useAuth(): AuthState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth must be used inside <AuthProvider>");
  return v;
}
