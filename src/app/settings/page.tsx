"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { api } from "@/lib/api-client";
import { useI18n } from "@/lib/i18n";
import type { Lang, UserSettings } from "@/lib/types";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Chip, ChipGroup } from "@/components/ui/Chip";
import { Field, Input } from "@/components/ui/Field";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Flag } from "@/components/ui/LangSwitch";
import { PageHeader } from "@/components/ui/PageHeader";
import { initials } from "@/components/ui/utils";
import { useToast } from "@/components/ui/Toast";
import { RequireAuth } from "@/components/shell/RequireAuth";
import { useAuth } from "@/components/shell/AuthProvider";
import { enablePush, hasPushSubscription, pushPermission, type PushState } from "@/components/shell/push";

const DAY_OPTIONS = [14, 10, 7, 5, 3, 2, 1, 0];
const LANGS: Lang[] = ["ru", "uz", "en"];

export default function SettingsPage() {
  return (
    <RequireAuth>
      <Settings />
    </RequireAuth>
  );
}

function Settings() {
  const { t, lang, setLang } = useI18n();
  const router = useRouter();
  const { user, org, settings, setSettings, logout } = useAuth();
  const { success, error } = useToast();
  const [days, setDays] = useState<number[]>(settings?.reminderDays ?? [14, 10, 7, 3, 1, 0]);
  const [daysState, setDaysState] = useState<"idle" | "saving" | "saved">("idle");
  const daysTimer = useRef<number | undefined>(undefined);

  const patch = async (body: Partial<Omit<UserSettings, "userId">>) => {
    const r = await api<{ settings: UserSettings }>("/api/settings", { method: "PATCH", body });
    if (r.settings) setSettings(r.settings);
    return r.settings;
  };

  // Load the freshest settings (the session copy may be stale after changes on another device).
  useEffect(() => {
    api<{ settings: UserSettings }>("/api/settings")
      .then((r) => {
        if (r.settings) {
          setSettings(r.settings);
          setDays(r.settings.reminderDays);
        }
      })
      .catch(() => {});
  }, [setSettings]);

  useEffect(() => () => window.clearTimeout(daysTimer.current), []);

  const toggleDay = (d: number) => {
    const next = days.includes(d) ? days.filter((x) => x !== d) : [...days, d].sort((a, b) => b - a);
    setDays(next);
    setDaysState("saving");
    window.clearTimeout(daysTimer.current);
    daysTimer.current = window.setTimeout(async () => {
      try {
        await patch({ reminderDays: next });
        setDaysState("saved");
      } catch (e) {
        setDaysState("idle");
        error(t("settings.saveError"), e instanceof Error ? e.message : undefined);
      }
    }, 500);
  };

  const changeLang = async (l: Lang) => {
    setLang(l);
    try {
      await patch({ lang: l });
    } catch {
      /* local change still applies */
    }
  };

  return (
    <div className="page-narrow pb-12">
      <PageHeader title={t("settings.title")} />
      <div className="grid gap-4">
        {/* profile first: on phones this page is «Профиль» in the bottom bar */}
        <section className="card flex flex-wrap items-center gap-4" aria-label={t("settings.account")}>
          <span className="avatar pointer-events-none size-14 text-[1.05rem]" aria-hidden="true">
            {initials(user?.name)}
          </span>
          <div className="grid min-w-0 flex-1 basis-[200px] gap-0.5">
            <b className="truncate font-display text-[1.15rem] font-bold tracking-[-0.02em]">{user?.name}</b>
            <span className="truncate text-sm font-semibold text-ink-2">{org?.name}</span>
            <span className="truncate text-sm text-ink-3">{user?.email}</span>
          </div>
        </section>

        <Section icon="bell" title={t("settings.channels")}>
          <div className="channel-head">
            <span className="channel-name">
              <span className="channel-ico" aria-hidden="true">
                <Icon name="home" size={18} />
              </span>
              {t("settings.inapp")}
            </span>
            <Badge tone="ok">{t("settings.inappNote")}</Badge>
          </div>
          <hr className="divider" />
          <PushBlock settings={settings} onSaved={setSettings} patch={patch} />
          <hr className="divider" />
          <TelegramBlock settings={settings} patch={patch} />
        </Section>

        <Section
          icon="calendar"
          title={t("settings.days")}
          aside={daysState === "saving" ? <Badge>{t("settings.saving")}</Badge> : daysState === "saved" ? <Badge tone="ok">{t("common.saved")}</Badge> : null}
        >
          <p className="m-0 text-sm text-ink-3">{t("settings.daysHint")}</p>
          <ChipGroup label={t("settings.days")}>
            {DAY_OPTIONS.map((d) => (
              <Chip key={d} multi selected={days.includes(d)} onClick={() => toggleDay(d)}>
                {d === 0 ? t("settings.dayZero") : t("common.days", { n: d })}
              </Chip>
            ))}
          </ChipGroup>
          {days.length === 0 && <p className="notice notice-warn m-0">{t("settings.daysNone")}</p>}
        </Section>

        <Section icon="globe" title={t("settings.lang")}>
          <ChipGroup label={t("settings.lang")}>
            {LANGS.map((l) => (
              <Chip key={l} selected={lang === l} onClick={() => void changeLang(l)} lang={l}>
                <Flag lang={l} />
                {t(`lang.${l}`)}
              </Chip>
            ))}
          </ChipGroup>
        </Section>

        {/* leaving is rare and final: a quiet text button at the end of the page, not a red one at the top */}
        <div className="mt-2 flex justify-center">
          <button
            type="button"
            className="inline-flex min-h-11 items-center gap-2 rounded-full px-4 font-semibold text-ink-3 transition-colors hover:bg-paper hover:text-[var(--color-red-ink)]"
            onClick={async () => {
              await logout();
              success(t("settings.loggedOut"));
              router.push("/");
            }}
          >
            <Icon name="logout" size={18} />
            {t("settings.logout")}
          </button>
        </div>
      </div>
    </div>
  );
}

function Section({ icon, title, aside, children }: { icon: IconName; title: string; aside?: ReactNode; children: ReactNode }) {
  const id = `s-${icon}`;
  return (
    <section className="card grid gap-4" aria-labelledby={id}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id={id} className="flex items-center gap-3 font-display text-[1.1rem] font-bold tracking-tight">
          <span className="ico-tile ico-tile-s" aria-hidden="true">
            <Icon name={icon} size={18} />
          </span>
          {title}
        </h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

type Patch = (b: Partial<Omit<UserSettings, "userId">>) => Promise<UserSettings>;

function PushBlock({ settings, onSaved, patch }: { settings: UserSettings | null; onSaved: (s: UserSettings) => void; patch: Patch }) {
  const { t } = useI18n();
  const { success, error } = useToast();
  const [perm, setPerm] = useState<PushState>("default");
  const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState<"enable" | "test" | null>(null);

  useEffect(() => {
    hasPushSubscription()
      .catch(() => false)
      .then((sub) => {
        setPerm(pushPermission());
        setSubscribed(sub);
      });
  }, []);

  const enable = async () => {
    setBusy("enable");
    try {
      await enablePush();
      setSubscribed(true);
      setPerm("granted");
      if (settings) {
        const s = await patch({ channels: { ...settings.channels, push: true } });
        if (s) onSaved(s);
      }
      success(t("settings.push.enabled"));
    } catch (e) {
      const code = e instanceof Error ? e.message : "";
      setPerm(pushPermission());
      if (code === "denied") error(t("settings.push.denied"));
      else if (code === "no_key") error(t("settings.push.noKey"));
      else if (code === "unsupported") error(t("settings.push.unsupported"));
      else error(t("common.error"), code || undefined);
    } finally {
      setBusy(null);
    }
  };

  const test = async () => {
    setBusy("test");
    try {
      const r = await api<{ ok: boolean; sent: number }>("/api/push/test", { method: "POST" });
      if (r.sent > 0) success(t("settings.push.sent", { n: r.sent }));
      else error(t("settings.push.notSent"));
    } catch (e) {
      error(t("common.error"), e instanceof Error ? e.message : undefined);
    } finally {
      setBusy(null);
    }
  };

  const on = perm === "granted" && subscribed;
  return (
    <div className="grid gap-3">
      <div className="channel-head">
        <span className="channel-name">
          <span className="channel-ico" aria-hidden="true">
            <Icon name="phone" size={18} />
          </span>
          {t("settings.push")}
        </span>
        {on ? <Badge tone="ok">{t("settings.push.on")}</Badge> : perm === "denied" ? <Badge>{t("settings.push.blocked")}</Badge> : perm === "unsupported" ? <Badge>{t("settings.push.unsupportedShort")}</Badge> : <Badge>{t("settings.off")}</Badge>}
      </div>
      {/* blocked in the browser is the user's own choice, not a failure: a muted line and how to undo it */}
      {perm === "denied" && (
        <div className="grid gap-1">
          <p className="m-0 text-sm text-ink-3">{t("settings.push.denied")}</p>
          <details className="push-how">
            <summary>{t("settings.push.how")}</summary>
            <ul>
              <li>{t("settings.push.how.chrome")}</li>
              <li>{t("settings.push.how.safari")}</li>
              <li>{t("settings.push.how.reload")}</li>
            </ul>
          </details>
        </div>
      )}
      {perm === "unsupported" && <p className="m-0 text-sm text-ink-3">{t("settings.push.unsupported")}</p>}
      <div className="btn-row">
        {!on && perm !== "unsupported" && perm !== "denied" && (
          <Button variant="dark" icon="bell" loading={busy === "enable"} disabled={busy !== null} onClick={() => void enable()}>
            {t("settings.push.enable")}
          </Button>
        )}
        {on && (
          <Button variant="white" icon="send" loading={busy === "test"} disabled={busy !== null} onClick={() => void test()}>
            {t("settings.push.test")}
          </Button>
        )}
      </div>
    </div>
  );
}

function TelegramBlock({ settings, patch }: { settings: UserSettings | null; patch: Patch }) {
  const { t } = useI18n();
  const { success, error } = useToast();
  const savedId = settings?.channels.telegram ? settings.telegramChatId : null;
  const [open, setOpen] = useState(false);
  const [chatId, setChatId] = useState("");
  const [busy, setBusy] = useState<"connect" | "test" | "off" | null>(null);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const valid = /^-?\d{3,20}$/.test(chatId.trim());

  const sendTest = async () => {
    const r = await api<{ ok: boolean; error?: string }>("/api/telegram/test", { method: "POST" });
    setResult(r.ok ? { ok: true, text: t("settings.telegram.ok") } : { ok: false, text: t("settings.telegram.fail", { e: r.error ?? "—" }) });
  };

  // one step for the user: save the number, then send a test message so they see it arrive
  const connect = async () => {
    if (!settings || !valid) return;
    setBusy("connect");
    setResult(null);
    try {
      await patch({ telegramChatId: chatId.trim(), channels: { ...settings.channels, telegram: true } });
      setOpen(false);
      // the number is saved at this point — a failed test message is a test result, not a save error
      await sendTest().catch((e: unknown) =>
        setResult({ ok: false, text: t("settings.telegram.fail", { e: e instanceof Error ? e.message : "—" }) }),
      );
    } catch (e) {
      error(t("settings.saveError"), e instanceof Error ? e.message : undefined);
    } finally {
      setBusy(null);
    }
  };

  const test = async () => {
    setBusy("test");
    setResult(null);
    try {
      await sendTest();
    } catch (e) {
      setResult({ ok: false, text: t("settings.telegram.fail", { e: e instanceof Error ? e.message : "—" }) });
    } finally {
      setBusy(null);
    }
  };

  const disconnect = async () => {
    if (!settings) return;
    setBusy("off");
    setResult(null);
    try {
      await patch({ telegramChatId: null, channels: { ...settings.channels, telegram: false } });
      setChatId("");
      success(t("settings.telegram.disconnected"));
    } catch (e) {
      error(t("settings.saveError"), e instanceof Error ? e.message : undefined);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="grid gap-3">
      <div className="channel-head">
        <span className="channel-name">
          <span className="channel-ico" aria-hidden="true">
            <Icon name="telegram" size={18} />
          </span>
          Telegram
        </span>
        {savedId ? <Badge tone="ok">{t("settings.on")}</Badge> : <Badge>{t("settings.off")}</Badge>}
      </div>

      {savedId ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm text-ink-3 tabular-nums">{t("settings.telegram.connectedTo", { id: savedId })}</span>
          <div className="btn-row">
            <Button size="s" variant="white" icon="send" loading={busy === "test"} disabled={busy !== null} onClick={() => void test()}>
              {t("settings.telegram.test")}
            </Button>
            <Button size="s" variant="ghost" loading={busy === "off"} disabled={busy !== null} onClick={() => void disconnect()}>
              {t("settings.telegram.disconnect")}
            </Button>
          </div>
        </div>
      ) : !open ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm text-ink-3">{t("settings.telegram.intro")}</span>
          <Button size="s" variant="white" icon="telegram" onClick={() => setOpen(true)}>
            {t("settings.telegram.connect")}
          </Button>
        </div>
      ) : (
        <form
          className="tg-setup"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void connect();
          }}
        >
          <ol className="tg-steps">
            <li>
              <span className="tg-num" aria-hidden="true">1</span>
              <div className="grid gap-2.5">
                <p className="m-0">{t("settings.telegram.step1")}</p>
                <a href="https://t.me/userinfobot" target="_blank" rel="noopener noreferrer" className="text-link w-fit gap-1.5 text-blue">
                  {t("settings.telegram.openBot")}
                  <Icon name="arrow-up-right" size={16} />
                </a>
              </div>
            </li>
            <li>
              <span className="tg-num" aria-hidden="true">2</span>
              <div className="grid gap-2.5">
                <p className="m-0">{t("settings.telegram.step2")}</p>
                <Field label={t("settings.telegram.chatId")} error={chatId.trim() && !valid ? t("settings.telegram.invalid") : undefined}>
                  <Input inputMode="numeric" value={chatId} onChange={(e) => setChatId(e.target.value)} placeholder="123456789" autoComplete="off" autoFocus />
                </Field>
              </div>
            </li>
          </ol>
          <div className="btn-row">
            <Button type="submit" variant="dark" size="s" loading={busy === "connect"} disabled={busy !== null || !valid}>
              {t("settings.telegram.save")}
            </Button>
            <Button variant="ghost" size="s" disabled={busy !== null} onClick={() => setOpen(false)}>
              {t("settings.telegram.cancel")}
            </Button>
          </div>
        </form>
      )}
      {result && (
        <p className={`notice m-0 ${result.ok ? "notice-ok" : "notice-bad"}`} role="status">
          {result.text}
        </p>
      )}
    </div>
  );
}
