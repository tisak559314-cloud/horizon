// TOOLS area components (builder, chat, costs, calculator, rules). Import from "@/components/tools".
// Each deal tool is self-contained (fetches its own data) so the deal workspace can also embed it in a tab.
export { DocumentBuilder } from "./DocumentBuilder";
export { DraftPaper, draftColumns } from "./DraftPaper";
export { DraftPrint } from "./DraftPrint";
export { DealChat } from "./DealChat";
export { ChatMarkdown } from "./ChatMarkdown";
export { DealCosts } from "./DealCosts";
export { BankFees } from "./BankFees";
export { DelayCalculator, type DelayCalculatorProps } from "./DelayCalculator";
export { PackagesEditor, quantityTolerance, type PackageRow } from "./PackagesEditor";
export { RulesCatalog } from "./RulesCatalog";
export { CalculatorView } from "./CalculatorView";
export { useDeal, type DealState } from "./useDeal";
