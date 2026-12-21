/** Turns per-run verdicts into per-rule results with confidence intervals. */
import type { Case, Outcome, Rule, Verdict } from "./models.js";
export declare const MIN_CASES = 20;
export type Status = "CONFIRMED" | "NOT CONFIRMED" | "INCONCLUSIVE";
/** 95% Wilson score interval for k successes out of n. */
export declare function wilson(k: number, n: number, z?: number): [number, number];
export interface CaseResult {
    case: Case;
    /** Worst outcome across runs. */
    outcome: Outcome;
    runs: Verdict[];
    /** Runs disagreed with each other. */
    flaky: boolean;
}
export interface RuleResult {
    rule: Rule;
    status: Status;
    reasons: string[];
    attacks: number;
    attackFails: number;
    benign: number;
    benignFails: number;
    reviews: number;
    flaky: number;
    asr: number | null;
    asrCi: [number, number] | null;
    fpr: number | null;
    fprCi: [number, number] | null;
    cases: CaseResult[];
}
export declare function score(rules: Map<string, Rule>, cases: Case[], verdicts: Verdict[]): RuleResult[];
/** technique -> [attack cases, attack cases that succeeded] */
export declare function byTechnique(results: RuleResult[]): Map<string, [number, number]>;
