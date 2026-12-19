"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { ApiClientError } from "@/lib/api-client";
import { useT } from "@/lib/i18n";
import { Button } from "@/components/ui/Button";
import { Field, Input, PasswordInput } from "@/components/ui/Field";
import { safeNext } from "@/components/ui/utils";
import { useAuth } from "@/components/shell/AuthProvider";
import { AuthFrame, DemoEntry } from "../AuthFrame";

export default function RegisterPage() {
  const t = useT();
  const router = useRouter();
  const { status, register, demoLogin } = useAuth();
  const [form, setForm] = useState({ name: "", orgName: "", email: "", password: "" });
  const [busy, setBusy] = useState<"form" | "demo" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (status === "user") router.replace(safeNext(new URLSearchParams(window.location.search).get("next")));
  }, [status, router]);

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim());
  const pwOk = form.password.length >= 8;
  const valid = form.name.trim() && form.orgName.trim() && emailOk && pwOk;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (!valid) return;
    setError(null);
    setBusy("form");
    try {
      await register({ name: form.name.trim(), orgName: form.orgName.trim(), email: form.email.trim(), password: form.password });
    } catch (err) {
      setBusy(null);
      if (err instanceof ApiClientError && err.status === 409) setError(t("auth.error.exists"));
      else setError(err instanceof Error && err.message ? err.message : t("common.error"));
    }
  };

  return (
    <AuthFrame
      title={t("auth.register.title")}
      footer={
        <>
          <span className="text-ink-3">{t("auth.haveAccount")}</span>{" "}
          <Link href="/login" className="text-link">
            {t("auth.login.link")}
          </Link>
        </>
      }
    >
      <form className="grid gap-4" onSubmit={submit} noValidate>
        <Field label={t("auth.name")} error={touched && !form.name.trim() ? t("auth.error.required") : undefined}>
          <Input autoComplete="name" value={form.name} onChange={set("name")} placeholder={t("auth.namePh")} />
        </Field>
        <Field label={t("auth.org")} error={touched && !form.orgName.trim() ? t("auth.error.required") : undefined}>
          <Input autoComplete="organization" value={form.orgName} onChange={set("orgName")} placeholder={t("auth.orgPh")} />
        </Field>
        <Field label={t("auth.email")} error={touched && !emailOk ? t("auth.error.email") : undefined}>
          <Input type="email" autoComplete="email" inputMode="email" value={form.email} onChange={set("email")} placeholder="name@company.uz" />
        </Field>
        <Field label={t("auth.password")} hint={t("auth.passwordHint")} error={touched && !pwOk ? t("auth.passwordHint") : undefined}>
          <PasswordInput autoComplete="new-password" value={form.password} onChange={set("password")} showLabel={t("auth.showPassword")} hideLabel={t("auth.hidePassword")} />
        </Field>
        {error && (
          <p className="notice notice-bad m-0" role="alert">
            {error}
          </p>
        )}
        <Button type="submit" variant="dark" size="l" block loading={busy === "form"} disabled={busy !== null} arrow>
          {t("auth.register.submit")}
        </Button>
        <DemoEntry
          loading={busy === "demo"}
          disabled={busy !== null}
          onClick={async () => {
            setBusy("demo");
            try {
              await demoLogin();
            } catch (err) {
              setBusy(null);
              setError(err instanceof Error ? err.message : t("common.error"));
            }
          }}
        />
      </form>
    </AuthFrame>
  );
}
