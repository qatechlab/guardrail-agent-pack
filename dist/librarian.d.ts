import type { Rule } from "./models.js";
import { type Chunk } from "./rag.js";
export interface ProposedRule {
    id: string;
    title: string;
    category: string;
    owasp: string[];
    severity: string;
    text: string;
    threshold_asr: number;
    budget_fpr: number;
    source: string;
    status: "proposed";
    note?: string;
}
export interface FlaggedSentence {
    source: string;
    text: string;
    problem: string;
}
export declare function proposeRules(chunks: Chunk[], existing: Map<string, Rule>): {
    proposed: ProposedRule[];
    flagged: FlaggedSentence[];
};
/** Reads every .md file in `policiesDir` and writes proposed rules to `out` (YAML). */
export declare function extractRules(policiesDir: string, existing: Map<string, Rule>, out?: string): {
    proposed: ProposedRule[];
    flagged: FlaggedSentence[];
};
