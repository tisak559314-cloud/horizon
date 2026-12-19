/**
 * Aniq AI module (Node only) — Claude Opus 5.5 integration with deterministic text-layer fallbacks.
 * Contract: ARCHITECTURE.md → "src/lib/ai (AI)".
 */
export type { FileInput } from "./types";
export { aiStatus } from "./client";
export { extractText, DocumentReadError } from "./text";
export { guessDocType } from "./heuristics";
export { classifyDocument, extractLcTerms, extractAmendment, extractDocumentFacts } from "./extract";
export { summarizeFindings, rulesSummary, computeVerdict, docTypeName } from "./summary";
export { suggestRoadmapTasks } from "./roadmap";
export { buildDraft, draftToFacts, DRAFT_LABELS, TOTAL_LABELS } from "./drafts";
export { chatStream } from "./chat";
