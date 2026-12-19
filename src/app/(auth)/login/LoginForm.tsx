"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ApiClientError } from "@/lib/api-client";
import { useT } from "@/lib/i18n";
import { Button } from "@/components/ui/Button";
import { Field, Input, PasswordInput } from "@/components/ui/Field";
import { safeNext, withNext } from "@/components/ui/utils";
import { useAuth } from "@/components/shell/AuthProvider";
import { AuthFrame, DemoEntry, focusFirstInvalid } from "../AuthFrame";

export function LoginForm() {
  const t = useT();
  const router = useRouter();
  const next = useSearchParams().get("next");
  const { status, login, demoLogin } = useAuth();
  const formRef = useRef<HTMLFormElement>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState<"form" | "demo" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (status === "user") router.replace(safeNext(next));
  }, [status, router, next]);

  const fail = (e: unknown) => {
    setBusy(null);
    if (e instanceof ApiClientError && (e.status === 401 || e.status === 400)) setError(t("auth.error.invalid"));
    else setError(e instanceof Error && e.message ? e.message : t("common.error"));
  };

  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

  // the button is always active: on a click with empty fields the user sees what is missing, right at the field
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (!emailOk || !password) {
      focusFirstInvalid(formRef.current);
      return;
    }
    setError(null);
    setBusy("form");
    try {
      await login(email.trim(), password);
    } catch (err) {
      fail(err);
    }
  };

  const demo = async () => {
    setError(null);
    setBusy("demo");
    try {
      await demoLogin();
    } catch (err) {
      fail(err);
    }
  };

  return (
    <AuthFrame
      title={t("auth.login.title")}
      // sent here from a page that needs an account: say why, and that the visitor comes back to the same place
      lead={safeNext(next, "") ? t("auth.next.login") : undefined}
      footer={
        <>
          <span className="text-ink-3">{t("auth.noAccount")}</span>{" "}
          <Link href={withNext("/register", next)} className="text-link">
            {t("auth.register.link")}
          </Link>
        </>
      }
    >
      <form ref={formRef} className="grid gap-4" onSubmit={submit} noValidate>
        <Field label={t("auth.email")} error={touched && !emailOk ? (email.trim() ? t("auth.error.email") : t("auth.error.required")) : undefined}>
          <Input type="email" autoComplete="email" inputMode="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.uz" />
        </Field>
        <Field label={t("auth.password")} error={touched && !password ? t("auth.error.required") : undefined}>
          <PasswordInput autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} showLabel={t("auth.showPassword")} hideLabel={t("auth.hidePassword")} />
        </Field>
        {error && (
          <p className="notice notice-bad m-0" role="alert">
            {error}
          </p>
        )}
        <Button type="submit" variant="dark" size="l" block loading={busy === "form"} disabled={busy !== null} arrow>
          {t("auth.login.submit")}
        </Button>
        <DemoEntry loading={busy === "demo"} disabled={busy !== null} onClick={() => void demo()} />
      </form>
    </AuthFrame>
  );
}
