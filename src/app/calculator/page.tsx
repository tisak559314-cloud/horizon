import type { Metadata } from "next";
import { CalculatorView } from "@/components/tools/CalculatorView";

export const metadata: Metadata = { title: "Калькулятор задержки оплаты" };

export default function CalculatorPage() {
  return <CalculatorView />;
}
