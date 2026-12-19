import type { Metadata } from "next";
import { RulesCatalog } from "@/components/tools/RulesCatalog";

export const metadata: Metadata = { title: "Каталог проверок 01–18" };

export default function RulesPage() {
  return <RulesCatalog />;
}
