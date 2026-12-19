import { pageMetadata } from "@/components/shell/meta";
import { CalculatorView } from "@/components/tools/CalculatorView";

// translated per the aniq_lang cookie
export const generateMetadata = () => pageMetadata("meta.calculator");

export default function CalculatorPage() {
  return <CalculatorView />;
}
