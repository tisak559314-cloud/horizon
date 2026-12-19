import type { Finding, RuleCode } from "../../types";
import type { Ctx } from "../context";
import { rule16, rule17, rule18 } from "./auth";
import { rule05, rule06 } from "./goods";
import { rule01, rule02 } from "./lc";
import { rule07, rule08, rule09 } from "./money";
import { rule10, rule11, rule12 } from "./packing";
import { rule03, rule04 } from "./parties";
import { rule13, rule14, rule15 } from "./transport";

export interface RuleDef {
  code: RuleCode;
  /** true → without LC terms the rule returns "needs_review: no LC terms" */
  needsLc: boolean;
  run: (ctx: Ctx) => Finding[];
}

export const RULES: RuleDef[] = [
  { code: "01", needsLc: true, run: rule01 },
  { code: "02", needsLc: true, run: rule02 },
  { code: "03", needsLc: true, run: rule03 },
  { code: "04", needsLc: false, run: rule04 },
  { code: "05", needsLc: true, run: rule05 },
  { code: "06", needsLc: true, run: rule06 },
  { code: "07", needsLc: false, run: rule07 },
  { code: "08", needsLc: true, run: rule08 },
  { code: "09", needsLc: true, run: rule09 },
  { code: "10", needsLc: false, run: rule10 },
  { code: "11", needsLc: false, run: rule11 },
  { code: "12", needsLc: false, run: rule12 },
  { code: "13", needsLc: true, run: rule13 },
  { code: "14", needsLc: true, run: rule14 },
  { code: "15", needsLc: true, run: rule15 },
  { code: "16", needsLc: false, run: rule16 },
  { code: "17", needsLc: true, run: rule17 },
  { code: "18", needsLc: false, run: rule18 },
];

export { rule01, rule02, rule03, rule04, rule05, rule06, rule07, rule08, rule09, rule10, rule11, rule12, rule13, rule14, rule15, rule16, rule17, rule18 };
export { placeMatches } from "./transport";
export { issuerMatches } from "./auth";
export { composition, significantTokens } from "./goods";
