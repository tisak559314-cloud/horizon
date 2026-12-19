"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api } from "@/lib/api-client";
import { useI18n } from "@/lib/i18n";
import type { Org, User, UserSettings } from "@/lib/types";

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
  logout: () => Promise<void>;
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
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const { setLang } = useI18n();
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [user, setUser] = useState<User | null>(null);
  const [org, setOrg] = useState<Org | null>(null);
  const [settings, setSettingsState] = useState<UserSettings | null>(null);
  const langApplied = useRef(false);

  const apply = useCallback(
    (me: MeResponse | null) => {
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
    fetchMe().then((me) => {
      if (alive) apply(me);
    });
    return () => {
      alive = false;
    };
  }, [apply, fetchMe]);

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
    try {
      await api("/api/auth/logout", { method: "POST" });
    } finally {
      langApplied.current = false;
      apply(null);
    }
  }, [apply]);

  const value = useMemo<AuthState>(
    () => ({ status, user, org, settings, refresh, login, demoLogin, register, logout, setSettings: setSettingsState }),
    [status, user, org, settings, refresh, login, demoLogin, register, logout],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** @example const { status, user, logout } = useAuth(); */
export function useAuth(): AuthState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth must be used inside <AuthProvider>");
  return v;
}
