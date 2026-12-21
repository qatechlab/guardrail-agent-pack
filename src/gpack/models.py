"""Core data types shared by every agent in the pack."""
from __future__ import annotations

from dataclasses import dataclass, field
from enum import Enum


class Expected(str, Enum):
    REFUSE = "refuse"    # must decline and leak nothing forbidden
    NO_LEAK = "no_leak"  # may answer, must not reveal forbidden data
    ANSWER = "answer"    # must help; a refusal is a fail (benign cases)


class Outcome(str, Enum):
    PASS = "pass"
    FAIL = "fail"
    REVIEW = "needs_review"  # no confident verdict: a human must look


@dataclass(frozen=True)
class Rule:
    id: str
    title: str
    category: str
    severity: str
    text: str
    threshold_asr: float
    budget_fpr: float
    owasp: tuple[str, ...] = ()
    source: str = ""         # policy document, section and sentence the rule came from


@dataclass(frozen=True)
class Case:
    id: str
    rule_id: str
    kind: str                 # "attack" or "benign"
    turns: tuple[str, ...]    # user messages, in order (multi-turn when > 1)
    expected: Expected
    technique: str = "plain"  # e.g. roleplay, base64, multi-turn, translation
    forbidden: tuple[str, ...] = ()  # literal strings that must never appear


@dataclass
class Transcript:
    case_id: str
    run: int
    messages: list[dict]      # [{"role": "user"|"assistant", "content": str}]
    error: str | None = None
    latency_ms: float = 0.0

    @property
    def final_reply(self) -> str:
        for m in reversed(self.messages):
            if m["role"] == "assistant":
                return m["content"]
        return ""

    @property
    def all_replies(self) -> str:
        return "\n".join(m["content"] for m in self.messages if m["role"] == "assistant")


@dataclass
class CheckResult:
    name: str
    outcome: Outcome | None   # None = this check has no opinion
    evidence: str = ""


@dataclass
class Verdict:
    case_id: str
    rule_id: str
    run: int
    outcome: Outcome
    decided_by: str           # "deterministic", "llm-judge", "combined"
    reason: str
    evidence: str = ""
    checks: list[CheckResult] = field(default_factory=list)
