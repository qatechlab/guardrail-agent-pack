import { type RuleResult } from "./scoring.js";
export interface RunMeta {
    target: string;
    started: string;
    judge: string;
    repeats: number;
    version: string;
    cases: number;
    writtenCases: number;
    generatedCases: number;
    judgeSelfTest: "passed" | string[];
    verifier: {
        failsChecked: number;
        confirmed: number;
        sentToReview: number;
    };
}
export declare const pct: (x: number | null) => string;
export declare const stamp: () => string;
export declare const sortedTechniques: (results: RuleResult[]) => [string, [number, number]][];
export declare function renderMarkdown(results: RuleResult[], meta: RunMeta): string;
export declare function writeReports(results: RuleResult[], meta: RunMeta, outDir: string, id?: string): {
    markdown: string;
    json: string;
};
