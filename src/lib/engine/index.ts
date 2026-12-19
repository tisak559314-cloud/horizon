/**
 * Aniq rule engine — pure TypeScript (no IO, no Next imports). Runs in the browser and in Node.
 * "Code computes, AI reads": money, dates, logic and finding statuses are computed here.
 */
export { RULES_VERSION } from "./context";
export type { CheckInput, DocInput } from "./context";
export { runChecks, diffRuns } from "./run";
export { effectiveTerms, blockedRules, changedFields, FIELD_RULES } from "./terms";
export { computeDeadlines } from "./deadlines";
export { buildRoadmap } from "./roadmap";
export type { RoadmapTaskDraft } from "./roadmap";
export { RULE_CATALOG } from "./catalog";
export type { RuleCatalogEntry } from "./catalog";
export * from "./dates";
export * from "./normalize";
export * from "./cost";
export * from "./fees";
export {
  pick, fmtNum, fmtMoney, fmtSigned, docTypeName, responsibleName, statusName, fieldName, finalLine,
} from "./messages";
