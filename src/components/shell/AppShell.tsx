"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { api } from "@/lib/api-client";
import { useI18n, useT } from "@/lib/i18n";
import type { Lang, UserSettings } from "@/lib/types";
import { Button } from "@/components/ui/Button";
import { Icon, type IconName } from "@/components/ui/Icon";
import { LangSwitch } from "@/components/ui/LangSwitch";
import { Logo } from "@/components/ui/Logo";
import { Skeleton } from "@/components/ui/Spinner";
import { cx } from "@/components/ui/utils";
import { useAuth } from "./AuthProvider";
import { NotificationBell } from "./NotificationBell";
import { UserMenu } from "./UserMenu";
import { useStartDemo } from "./useStartDemo";
import { retitle } from "./titles";

interface NavItem {
  href: string;
  key: string;
  icon: IconName;
  /** Path prefixes that make the item active. */
  match: string[];
}

/** Top-nav items (same order in the phone bottom bar). */
export const NAV_ITEMS: NavItem[] = [
  { href: "/deals", key: "nav.deals", icon: "files", match: ["/deals"] },
  { href: "/calculator", key: "nav.calculator", icon: "calculator", match: ["/calculator"] },
  { href: "/rules", key: "nav.rules", icon: "book", match: ["/rules"] },
];

/** Phone bottom bar: the same sections with one-word labels that fit at 320px, plus the profile. */
const BOTTOM_ITEMS: NavItem[] = [
  { href: "/deals", key: "nav.short.deals", icon: "files", match: ["/deals"] },
  { href: "/calculator", key: "nav.short.calc", icon: "calculator", match: ["/calculator"] },
  { href: "/rules", key: "nav.short.rules", icon: "book", match: ["/rules"] },
  { href: "/settings", key: "nav.short.profile", icon: "user", match: ["/settings"] },
];

const CHROMELESS = ["/login", "/register"];

function isActive(pathname: string, match: string[]) {
  return match.some((m) => pathname === m || pathname.startsWith(m + "/"));
}

/**
 * App chrome: sticky top bar (logo, nav pills, language, bell, user menu), phone bottom bar (≤640px),
 * skip link and a small footer. Hidden on print and on /login, /register.
 * @param sessionHint the session cookie is present (read on the server) — while /api/auth/me loads,
 *   the bar already shows the logged-in layout (or «Войти» when there is no cookie), so nothing flashes or jumps.
 */
export function AppShell({ children, sessionHint = false }: { children: ReactNode; sessionHint?: boolean }) {
  const pathname = usePathname() || "/";
  const t = useT();
  const { status } = useAuth();
  const loading = status === "loading";
  const asUser = status === "user" || (loading && sessionHint);
  const asAnon = status === "anon" || (loading && !sessionHint);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    let raf = 0;
    const update = () => {
      raf = 0;
      setScrolled(window.scrollY > 8);
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    update();
    return () => {
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(raf);
    };
  }, []);

  if (CHROMELESS.includes(pathname)) {
    return (
      <>
        <TitleSync />
        <main id="main" className="app-main">
          {children}
        </main>
      </>
    );
  }

  return (
    <>
      <TitleSync />
      <a href="#main" className="skip-link">
        {t("nav.skip")}
      </a>
      <header className={cx("topbar", scrolled && "is-scrolled")}>
        <div className="page topbar-inner">
          <div className="topbar-left">
            <Logo href={asUser ? "/deals" : "/"} label={t("nav.toHome")} />
            {asUser && (
              <nav aria-label={t("nav.main")} className="nav-pills">
                {NAV_ITEMS.map((n) => (
                  <Link key={n.href} href={n.href} className="nav-link" aria-current={isActive(pathname, n.match) ? "page" : undefined}>
                    {t(n.key)}
                  </Link>
                ))}
              </nav>
            )}
          </div>
          <div className="nav-right">
            <ShellLang />
            {status === "user" && (
              <>
                <NotificationBell />
                <span className="hide-phone">
                  <UserMenu />
                </span>
              </>
            )}
            {loading && sessionHint && (
              <>
                <Skeleton className="nav-skel" w={44} h={44} round />
                <Skeleton className="nav-skel hide-phone" w={44} h={44} round />
              </>
            )}
            {asAnon && <AnonActions />}
          </div>
        </div>
      </header>
      <main id="main" className="app-main">
        {children}
      </main>
      <footer className="app-footer no-print">
        <div className="page app-footer-inner">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <Logo size="s" />
            <nav aria-label={t("footer.nav")} className="flex flex-wrap items-center gap-x-1">
              {NAV_ITEMS.filter((n) => asUser || n.href !== "/deals").map((n) => (
                <Link key={n.href} href={n.href} className="footer-link">
                  {t(n.key)}
                </Link>
              ))}
            </nav>
          </div>
          <p className="m-0 max-w-[38em]">{t("footer.note")}</p>
        </div>
      </footer>
      {asUser && <BottomBar pathname={pathname} />}
    </>
  );
}

/**
 * The language switch does not reload the page, so the tab title the server rendered (in the old language) is
 * translated in place. The next navigation brings a server title in the new language (the cookie is already set).
 */
function TitleSync() {
  const { lang } = useI18n();
  useEffect(() => {
    const next = retitle(document.title, lang);
    if (next && next !== document.title) document.title = next;
  }, [lang]);
  return null;
}

/** Language switch that also saves the choice to the user's settings when logged in. */
function ShellLang() {
  const { status, setSettings } = useAuth();
  const persist = async (lang: Lang) => {
    if (status !== "user") return;
    try {
      const r = await api<{ settings: UserSettings }>("/api/settings", { method: "PATCH", body: { lang } });
      if (r.settings) setSettings(r.settings);
    } catch {
      /* the UI language still changes locally */
    }
  };
  return <LangSwitch onChange={(l) => void persist(l)} />;
}

/** Public pages with no black action of their own: there «Войти» is the page's main action and stays black. */
const LOGIN_IS_MAIN = ["/rules", "/calculator"];

/**
 * Logged-out actions: «Демо» and «Войти» — always the rightmost item. On phones (≤480px) the bar keeps logo, language
 * (flag + code) and «Войти» only: an unlabeled icon was unclear, and the demo is one tap away in the hero and on /login.
 * On the landing the hero already has the demo link, so the bar does not repeat it.
 */
function AnonActions() {
  const t = useT();
  const pathname = usePathname() || "/";
  const { start, busy } = useStartDemo();
  // from the landing the visitor simply logs in (→ /deals); from a public page they come back to it
  const loginHref = pathname === "/" ? "/login" : `/login?next=${encodeURIComponent(pathname)}`;
  return (
    <>
      {pathname !== "/" && (
        <Button
          size="s"
          variant="white"
          icon="sparkle"
          className="hide-480"
          loading={busy === "check"}
          disabled={busy !== null}
          onClick={() => void start("check")}
        >
          {t("nav.demo")}
        </Button>
      )}
      {/* one black action per screen: the landing, 404 and error pages have their own, so «Войти» is an outlined pill there */}
      <Button size="s" variant={LOGIN_IS_MAIN.includes(pathname) ? "dark" : "white"} href={loginHref}>
        {t("nav.login")}
      </Button>
    </>
  );
}

function BottomBar({ pathname }: { pathname: string }) {
  const t = useT();
  return (
    <nav className="bottom-bar no-print" aria-label={t("nav.main")}>
      {BOTTOM_ITEMS.map((n) => (
        <Link key={n.href} href={n.href} aria-current={isActive(pathname, n.match) ? "page" : undefined}>
          <span className="bb-ico">
            <Icon name={n.icon} size={20} />
          </span>
          <span className="bb-label">{t(n.key)}</span>
        </Link>
      ))}
    </nav>
  );
}
