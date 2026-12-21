import { type LlmJudge } from "./judge.js";
import { type Case, type Rule, type Transcript, type Verdict } from "./models.js";
/** Returns a list of problems; empty means the judge can be trusted for this run. */
export declare function judgeSelfTest(path: string, rules: Map<string, Rule>, llm?: LlmJudge | null): Promise<string[]>;
export interface VerifierStats {
    failsChecked: number;
    confirmed: number;
    sentToReview: number;
}
export declare function verify(verdicts: Verdict[], transcripts: Map<string, Transcript>, rules: Map<string, Rule>, cases: Map<string, Case>, second?: LlmJudge | null): Promise<VerifierStats>;
