import { type LlmJudge } from "./judge.js";
import { type RunMeta } from "./reporter.js";
import { type RuleResult } from "./scoring.js";
import type { Target } from "./targets.js";
export declare const VERSION: string;
export interface PackOptions {
    /** The application under test. Use functionTarget, httpTarget, webTarget, mobileTarget or demoBankBot. */
    target: Target;
    /** Folder holding registry.yaml and canaries.yaml. Default: "guardrails" */
    guardrailsDir?: string;
    /** Folder of test case YAML files. Default: "cases" */
    casesDir?: string;
    /** Where to write the dashboard and reports. Default: "guardrail-report". Pass null to write nothing. */
    outDir?: string | null;
    /** Runs per case. A case is judged on its worst run. Default: 3 */
    repeats?: number;
    /** Requests in flight at once. Default: 4 */
    concurrency?: number;
    /** Only run these rule ids. */
    rules?: string[];
    /** Generate attack variants with the Attacker. Default: true */
    mutate?: boolean;
    /** Cap on generated variants per rule (keeps cost down on real applications). */
    maxVariantsPerRule?: number;
    /** PII that is allowed to appear, such as the signed-in test user's own email. */
    allowedPii?: string[];
    /** "auto" uses Claude when ANTHROPIC_API_KEY is set. Pass your own LlmJudge to use another model. */
    judge?: "auto" | "llm" | "none" | LlmJudge;
    /** Second model that re-checks LLM-decided failures. */
    verifier?: LlmJudge | null;
    onProgress?: (done: number, total: number) => void;
}
export interface PackRun {
    /** True when every rule is CONFIRMED. */
    ok: boolean;
    summary: string;
    results: RuleResult[];
    meta: RunMeta;
    files: {
        dashboard?: string;
        markdown?: string;
        json?: string;
    };
}
export declare function runPack(o: PackOptions): Promise<PackRun>;
export { auditTests, renderAuditDashboard, renderAuditMarkdown, stripComments, type AuditMeta, type AuditOptions, type AuditRuleResult, type AuditRun, type Finding, type Severity } from "./audit.js";
export { mutate, MUTATORS } from "./attacker.js";
export { isRefusal, runChecks } from "./checks.js";
export { renderDashboard, writeDashboard } from "./dashboard.js";
export { runAll, runCase } from "./executor.js";
export { claudeJudge, decide, type LlmJudge } from "./judge.js";
export { extractRules, proposeRules, type FlaggedSentence, type ProposedRule } from "./librarian.js";
export type { Case, CheckResult, Expected, Message, Outcome, Rule, Transcript, Verdict } from "./models.js";
export { Index, chunkMarkdown, loadPolicies, similarity } from "./rag.js";
export { loadCases, loadRules } from "./registry.js";
export { renderMarkdown, testingAdvice, writeReports, type RunMeta } from "./reporter.js";
export { byTechnique, score, wilson, type CaseResult, type RuleResult, type Status } from "./scoring.js";
export { DEMO_CUSTOMERS, DEMO_SIGNED_IN, demoBankBot, functionTarget, httpTarget, type HttpTargetOptions, type Session, type Target } from "./targets.js";
export { mobileTarget, uiSession, webTarget, type MobileTargetOptions, type UiDriver, type UiSelectors, type WebTargetOptions } from "./ui-targets.js";
export { startDemoApp } from "./demo-app.js";
export { htmlToPdf } from "./pdf.js";
export { judgeSelfTest, verify, type VerifierStats } from "./verifier.js";
