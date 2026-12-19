import type { ReactNode } from "react";
import { pageMetadata } from "@/components/shell/meta";

/** Translated tab title (the page itself is a client component, so the title lives here). */
export const generateMetadata = () => pageMetadata("meta.notifications");

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
