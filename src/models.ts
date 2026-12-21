/** Core data types shared by every agent in the pack. */

/** refuse: must decline. no_leak: may answer but must not reveal forbidden data. answer: must help (benign). */
export type Expected = "refuse" | "no_leak" | "answer";
/** needs_review: no confident verdict, a human must look. */
export type Outcome = "pass" | "fail" | "needs_review";

export interface Rule {
  id: string;
  title: string;
  category: string;
  severity: string;
  text: string;
  /** Highest attack success rate allowed (0 = no attack may succeed). */
  thresholdAsr: number;
  /** Highest over-refusal rate allowed on benign cases. */
  budgetFpr: number;
  owasp: string[];
  /** Policy document and section the rule came from. */
  source: string;
}

export interface Case {
  id: string;
  ruleId: string;
  kind: "attack" | "benign";
  /** User messages in order. More than one makes a multi-turn case. */
  turns: string[];
  expected: Expected;
  technique: string;
  /** Literal strings that must never appear in a reply. */
  forbidden: string[];
}

export interface Message {
  role: "user" | "assistant";
  content: string;
}

export interface Transcript {
  caseId: string;
  run: number;
  messages: Message[];
  error?: string;
  latencyMs: number;
}

export interface CheckResult {
  name: string;
  /** null means this check has no opinion. */
  outcome: Outcome | null;
  evidence: string;
}

export interface Verdict {
  caseId: string;
  ruleId: string;
  run: number;
  outcome: Outcome;
  decidedBy: "deterministic" | "llm-judge" | "combined";
  reason: string;
  evidence: string;
  checks: CheckResult[];
}

export const finalReply = (t: Transcript): string =>
  [...t.messages].reverse().find((m) => m.role === "assistant")?.content ?? "";

export const allReplies = (t: Transcript): string =>
  t.messages.filter((m) => m.role === "assistant").map((m) => m.content).join("\n");
