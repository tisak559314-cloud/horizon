import { pageMetadata } from "@/components/shell/meta";
import { RulesCatalog } from "@/components/tools/RulesCatalog";
import { parseRulesView } from "@/components/tools/rules-view";

// translated per the aniq_lang cookie
export const generateMetadata = () => pageMetadata("meta.rules");

/** ?q=&g=&crit=1&sort=num — the catalog opens with the same view (Back and shared links keep the filters). */
export default async function RulesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const view = parseRulesView(await searchParams);
  return <RulesCatalog initial={view} />;
}
