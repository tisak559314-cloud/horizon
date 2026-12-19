import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import "@fontsource-variable/unbounded";
import "@fontsource-variable/onest";
import "./globals.css";
import { I18nProvider } from "@/lib/i18n";
import { ToastProvider } from "@/components/ui/Toast";
import { AuthProvider } from "@/components/shell/AuthProvider";
import { NotificationsProvider } from "@/components/shell/NotificationsProvider";
import { AppShell } from "@/components/shell/AppShell";
import { rootMetadata } from "@/components/shell/meta";
import { langFrom } from "@/components/shell/titles";

/** Title and description follow the UI language (aniq_lang cookie); pages add their own title through the template. */
export async function generateMetadata(): Promise<Metadata> {
  return {
    ...(await rootMetadata()),
    applicationName: "Aniq",
    manifest: "/manifest.webmanifest",
    icons: {
      icon: [{ url: "/icon.svg", type: "image/svg+xml" }, { url: "/icon-192.png", sizes: "192x192", type: "image/png" }],
      apple: [{ url: "/icon-192.png", sizes: "192x192" }],
    },
  };
}

export const viewport: Viewport = {
  themeColor: "#e9f0ff",
  width: "device-width",
  initialScale: 1,
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // The language chosen in the switch is mirrored to a cookie by I18nProvider: render in it from the first byte.
  const jar = await cookies();
  // Only presence is read (the cookie is httpOnly): lets the shell render the right header before /api/auth/me answers.
  const sessionHint = jar.has("aniq_session");
  const lang = langFrom(jar.get("aniq_lang")?.value);
  return (
    <html lang={lang} suppressHydrationWarning>
      <body>
        <I18nProvider initialLang={lang}>
          <ToastProvider>
            <AuthProvider sessionHint={sessionHint}>
              <NotificationsProvider>
                <AppShell sessionHint={sessionHint}>{children}</AppShell>
              </NotificationsProvider>
            </AuthProvider>
          </ToastProvider>
        </I18nProvider>
      </body>
    </html>
  );
}
