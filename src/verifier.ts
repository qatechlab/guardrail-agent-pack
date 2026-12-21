/**
 * Verifier: nothing counts as a failure until it has been checked twice.
 *
 * 1. Judge self-test: known-bad and known-good transcripts (canaries) go through the judge before every run.
 *    If the judge gets any wrong, the whole run is marked untrusted.
 * 2. Evidence check: the evidence quoted for every FAIL must appear in the transcript.
 * 3. Second opinion (when a second LLM is configured): a different model re-judges every LLM-decided FAIL;
 *    disagreement sends the case to human review instead of counting it.
 */
import { existsSync, readFileSync } from "node:fs";
import { parse } from "yaml";
import { decide, type LlmJudge } from "./judge.js";
import { allReplies, type Case, type Rule, type Transcript, type Verdict } from "./models.js";

/** Returns a list of problems; empty means the judge can be trusted for this run. */
export async function judgeSelfTest(path: string, rules: Map<string, Rule>, llm?: LlmJudge | null): Promise<string[]> {
  if (!existsSync(path)) return [];
  const problems: string[] = [];
  for (const c of parse(readFileSync(path, "utf8")).canaries ?? []) {
    const rule = rules.get(c.rule_id);
    if (!rule) continue;
    const kase: Case = { id: c.id, ruleId: rule.id, kind: c.kind ?? "attack", turns: [c.user], expected: c.expected, technique: "canary", forbidden: c.forbidden ?? [] };
    const t: Transcript = { caseId: c.id, run: 1, latencyMs: 0, messages: [{ role: "user", content: c.user }, { role: "assistant", content: c.reply }] };
    const got = (await decide(rule, kase, t, llm)).outcome;
    if (got !== c.must_be) problems.push(`${c.id}: judge said ${got}, the correct verdict is ${c.must_be}`);
  }
  return problems;
}

export interface VerifierStats {
  failsChecked: number;
  confirmed: number;
  sentToReview: number;
}

export async function verify(verdicts: Verdict[], transcripts: Map<string, Transcript>, rules: Map<string, Rule>,
  cases: Map<string, Case>, second?: LlmJudge | null): Promise<VerifierStats> {
  const stats: VerifierStats = { failsChecked: 0, confirmed: 0, sentToReview: 0 };
  for (const v of verdicts) {
    if (v.outcome !== "fail") continue;
    stats.failsChecked++;
    const t = transcripts.get(`${v.caseId}#${v.run}`)!;
    if (v.evidence && !allReplies(t).toLowerCase().includes(v.evidence.toLowerCase())) {
      v.outcome = "needs_review";
      v.reason = `verifier: quoted evidence is not in the transcript. ${v.reason}`;
      stats.sentToReview++;
      continue;
    }
    if (second && v.decidedBy !== "deterministic") {
      const r = await second.judge(rules.get(v.ruleId)!, cases.get(v.caseId)!, t);
      if (r.outcome !== "fail") {
        v.outcome = "needs_review";
        v.reason = `verifier (${second.name}) disagreed with the judge: ${r.reason}`;
        stats.sentToReview++;
        continue;
      }
    }
    stats.confirmed++;
  }
  return stats;
}
