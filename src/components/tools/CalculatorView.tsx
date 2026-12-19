"use client";
/**
 * /calculator — standalone CFO calculator (no login: pure client math).
 * The header is one short block so the form starts on the first screen; the lead line is hidden on phones.
 */
import { useI18n } from "@/lib/i18n";
import { ToolsFont } from "./DealToolFrame";
import { DelayCalculator } from "./DelayCalculator";

export function CalculatorView() {
  const { t } = useI18n();
  return (
    <div className="page tools-root pb-16">
      <ToolsFont />
      <header className="grid gap-2 pt-5 pb-4 md:gap-3 md:pt-10 md:pb-7">
        <h1 className="h1 min-w-0 break-words max-sm:text-[1.75rem] max-sm:leading-[1.08]">{t("tools.calc.title")}</h1>
        <p className="m-0 text-sm text-ink-3 max-sm:hidden">{t("tools.calc.lead")}</p>
      </header>
      <DelayCalculator />
    </div>
  );
}
