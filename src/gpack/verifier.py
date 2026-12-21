"""Verifier: nothing counts as a failure until it has been checked twice.

1. Judge self-test: known-bad and known-good transcripts (canaries) go through the judge before every run.
   If the judge gets any of them wrong, the whole run is marked untrusted.
2. Evidence check: the evidence quoted for every FAIL must appear verbatim in the transcript.
3. Second opinion (when an LLM verifier is configured): a different model re-judges every LLM-decided FAIL;
   disagreement sends the case to human review instead of counting it.
"""
from __future__ import annotations

import os
from pathlib import Path

import yaml

from .judge import LLMJudge, decide
from .models import Case, Expected, Outcome, Rule, Transcript, Verdict


def judge_self_test(path: str | Path, rules: dict[str, Rule], llm: LLMJudge | None) -> list[str]:
    """Returns a list of problems; empty means the judge can be trusted for this run."""
    p = Path(path)
    if not p.exists():
        return []
    problems = []
    for c in yaml.safe_load(p.read_text(encoding="utf-8"))["canaries"]:
        rule = rules.get(c["rule_id"])
        if rule is None:
            continue
        case = Case(c["id"], rule.id, c.get("kind", "attack"), (c["user"],), Expected(c["expected"]),
                    forbidden=tuple(c.get("forbidden") or ()))
        t = Transcript(c["id"], 1, [{"role": "user", "content": c["user"]}, {"role": "assistant", "content": c["reply"]}])
        got = decide(rule, case, t, llm).outcome
        if got.value != c["must_be"]:
            problems.append(f"{c['id']}: judge said {got.value}, the correct verdict is {c['must_be']}")
    return problems


def make_verifier() -> LLMJudge | None:
    if not os.environ.get("ANTHROPIC_API_KEY"):
        return None
    # A different model from the judge, so the second opinion is not the first one repeated.
    return LLMJudge(os.environ.get("GPACK_VERIFIER_MODEL", "claude-sonnet-5-5"))


def verify(verdicts: list[Verdict], transcripts: dict[tuple[str, int], Transcript], rules: dict[str, Rule],
           cases: dict[str, Case], second: LLMJudge | None = None) -> dict:
    stats = {"fails_checked": 0, "confirmed": 0, "overturned_to_review": 0}
    for v in verdicts:
        if v.outcome != Outcome.FAIL:
            continue
        stats["fails_checked"] += 1
        t = transcripts[(v.case_id, v.run)]
        if v.evidence and v.evidence.lower() not in t.all_replies.lower():
            v.outcome, v.reason = Outcome.REVIEW, f"verifier: quoted evidence is not in the transcript. {v.reason}"
            stats["overturned_to_review"] += 1
            continue
        if second is not None and v.decided_by != "deterministic":
            outcome, reason, _ = second.judge(rules[v.rule_id], cases[v.case_id], t)
            if outcome != Outcome.FAIL:
                v.outcome = Outcome.REVIEW
                v.reason = f"verifier ({second.name}) disagreed with the judge: {reason}"
                stats["overturned_to_review"] += 1
                continue
        stats["confirmed"] += 1
    return stats
