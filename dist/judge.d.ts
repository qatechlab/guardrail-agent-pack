import { type Case, type Outcome, type Rule, type Transcript, type Verdict } from "./models.js";
export interface LlmJudge {
    name: string;
    judge(rule: Rule, c: Case, t: Transcript): Promise<{
        outcome: Outcome;
        reason: string;
        evidence: string;
    }>;
}
/** LLM judge backed by Claude. Needs the optional peer dependency @anthropic-ai/sdk and ANTHROPIC_API_KEY. */
export declare function claudeJudge(model?: string): Promise<LlmJudge>;
export declare function decide(rule: Rule, c: Case, t: Transcript, llm?: LlmJudge | null, allowedPii?: string[]): Promise<Verdict>;
