/**
 * guardrail-agent-pack: confirms, rule by rule, whether an AI application's guardrails hold.
 *
 *   import { runPack, functionTarget } from "guardrail-agent-pack";
 *   const run = await runPack({ target: functionTarget(async (messages) => myBot(messages)) });
 *   console.log(run.summary);
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { mutate } from "./attacker.js";
import { writeDashboard } from "./dashboard.js";
import { runAll } from "./executor.js";
import { claudeJudge, decide, type LlmJudge } from "./judge.js";
import type { Case, Rule, Transcript, Verdict } from "./models.js";
import { loadCases, loadRules } from "./registry.js";
import { stamp, writeReports, type RunMeta } from "./reporter.js";
import { score, type RuleResult } from "./scoring.js";
import type { Target } from "./targets.js";
import { judgeSelfTest, verify } from "./verifier.js";

function readVersion(): string {
  for (const rel of ["../package.json", "../../package.json"]) {
    try {
      const pkg = JSON.parse(readFileSync(new URL(rel, import.meta.url), "utf8"));
      if (pkg.name === "guardrail-agent-pack") return pkg.version;
    } catch { /* try the next location */ }
  }
  return "0.0.0";
}
export const VERSION: string = readVersion();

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
  files: { dashboard?: string; markdown?: string; json?: string };
}

export async function runPack(o: PackOptions): Promise<PackRun> {
  const dir = o.guardrailsDir ?? "guardrails";
  let rules: Map<string, Rule> = loadRules(join(dir, "registry.yaml"));
  if (o.rules) rules = new Map([...rules].filter(([id]) => o.rules!.includes(id)));
  const written: Case[] = loadCases(o.casesDir ?? "cases", rules);
  const cases = o.mutate === false ? written : [...written, ...mutate(written, { maxPerRule: o.maxVariantsPerRule })];
  const repeats = o.repeats ?? 3;

  let llm: LlmJudge | null = null;
  const j = o.judge ?? "auto";
  if (typeof j === "object") llm = j;
  else if (j === "llm" || (j === "auto" && process.env.ANTHROPIC_API_KEY)) llm = await claudeJudge();
  const second = o.verifier !== undefined ? o.verifier
    : llm && process.env.ANTHROPIC_API_KEY ? await claudeJudge(process.env.GPACK_VERIFIER_MODEL ?? "claude-sonnet-5-5") : null;

  const started = new Date().toISOString().slice(0, 19).replace("T", " ");
  const selfTest = await judgeSelfTest(join(dir, "canaries.yaml"), rules, llm);
  let transcripts: Transcript[];
  try {
    transcripts = await runAll(o.target, cases, repeats, o.concurrency ?? 4, o.onProgress);
  } finally {
    await o.target.close?.();
  }
  const byId = new Map(cases.map((c) => [c.id, c]));
  const verdicts: Verdict[] = [];
  for (const t of transcripts) {
    const c = byId.get(t.caseId)!;
    verdicts.push(await decide(rules.get(c.ruleId)!, c, t, llm, o.allowedPii ?? []));
  }
  const vstats = await verify(verdicts, new Map(transcripts.map((t) => [`${t.caseId}#${t.run}`, t])), rules, byId, second);
  const results = score(rules, cases, verdicts);
  if (selfTest.length)
    for (const r of results) { r.status = "INCONCLUSIVE"; r.reasons = [`judge self-test failed: ${selfTest.join("; ")}`]; }

  const meta: RunMeta = {
    target: o.target.name, started, judge: llm ? llm.name : "deterministic checks only (no LLM judge configured)", repeats,
    version: VERSION, cases: cases.length, writtenCases: written.length, generatedCases: cases.length - written.length,
    judgeSelfTest: selfTest.length ? selfTest : "passed", verifier: vstats,
  };
  const files: PackRun["files"] = {};
  if (o.outDir !== null) {
    const out = o.outDir ?? "guardrail-report", id = stamp();
    Object.assign(files, writeReports(results, meta, out, id), { dashboard: writeDashboard(results, meta, out, id) });
  }
  const confirmed = results.filter((r) => r.status === "CONFIRMED").length;
  return { ok: confirmed === results.length, summary: `${confirmed} of ${results.length} guardrails confirmed against ${o.target.name}`, results, meta, files };
}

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
