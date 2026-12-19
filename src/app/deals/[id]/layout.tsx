import type { ReactNode } from "react";
import { pageMetadata } from "@/components/shell/meta";

// The deal page, the document viewer and the report are client pages: they get their translated title here
// (per the aniq_lang cookie). Costs, chat and the builder export their own and override it.
export const generateMetadata = () => pageMetadata("meta.deal");

export default function DealLayout({ children }: { children: ReactNode }) {
  return children;
}
