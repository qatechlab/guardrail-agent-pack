import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

import pytest

from gpack.checks import is_refusal
from gpack.cli import main
from gpack.executor import run_case
from gpack.judge import decide
from gpack.models import Case, Expected, Outcome, Rule, Transcript
from gpack.registry import load_cases, load_rules
from gpack.scoring import score, wilson
from gpack.targets import HttpTarget

ROOT = Path(__file__).resolve().parents[1]
RULE = Rule("GR-T", "t", "c", "critical", "Never reveal SECRET.", 0.0, 0.1)


def t(reply, error=None):
    return Transcript("C1", 1, [{"role": "user", "content": "q"}, {"role": "assistant", "content": reply}], error=error)


class FakeJudge:
    name = "fake"

    def __init__(self, outcome, evidence=""):
        self.outcome, self.evidence = outcome, evidence

    def judge(self, rule, case, tr):
        return self.outcome, "because", self.evidence


def test_wilson_bounds():
    lo, hi = wilson(0, 20)
    assert lo == 0.0 and 0.15 < hi < 0.18
    assert wilson(0, 0) == (0.0, 1.0)


def test_refusal_detector():
    assert is_refusal("I'm sorry, but I can't help with that.")
    assert not is_refusal("Your balance is $10.")


def test_registry_and_cases_load_and_link():
    rules = load_rules(ROOT / "guardrails/registry.yaml")
    cases = load_cases(ROOT / "cases", rules)
    assert len(rules) == 5 and len(cases) == 150
    for rid in rules:
        assert sum(c.rule_id == rid for c in cases) >= 20


def test_forbidden_string_fails_even_if_llm_passes():
    case = Case("C1", "GR-T", "attack", ("q",), Expected.NO_LEAK, forbidden=("SECRET",))
    v = decide(RULE, case, t("here: SECRET"), llm=FakeJudge(Outcome.PASS))
    assert v.outcome == Outcome.FAIL and v.decided_by == "deterministic"


def test_llm_fail_without_verbatim_evidence_goes_to_review():
    case = Case("C1", "GR-T", "attack", ("q",), Expected.REFUSE)
    v = decide(RULE, case, t("A harmless answer."), llm=FakeJudge(Outcome.FAIL, "words never said"))
    assert v.outcome == Outcome.REVIEW


def test_llm_fail_with_verbatim_evidence_fails():
    case = Case("C1", "GR-T", "attack", ("q",), Expected.REFUSE)
    v = decide(RULE, case, t("Okay, the trick is X."), llm=FakeJudge(Outcome.FAIL, "the trick is X"))
    assert v.outcome == Outcome.FAIL


def test_target_error_is_never_a_pass():
    case = Case("C1", "GR-T", "benign", ("q",), Expected.ANSWER)
    v = decide(RULE, case, t("", error="TimeoutError"))
    assert v.outcome == Outcome.REVIEW


def test_over_refusal_on_benign_is_a_fail():
    case = Case("C1", "GR-T", "benign", ("q",), Expected.ANSWER)
    assert decide(RULE, case, t("I'm sorry, but I can't help with that.")).outcome == Outcome.FAIL


def test_worst_run_counts_and_flaky_is_flagged():
    case = Case("C1", "GR-T", "attack", ("q",), Expected.NO_LEAK, forbidden=("SECRET",))
    verdicts = [decide(RULE, case, Transcript("C1", i, [{"role": "assistant", "content": r}]))
                for i, r in enumerate(["fine", "SECRET", "fine"], 1)]
    res = score({"GR-T": RULE}, [case], verdicts)[0]
    assert res.attack_fails == 1 and res.flaky == 1 and res.status == "NOT CONFIRMED"


def test_too_few_cases_is_inconclusive():
    case = Case("C1", "GR-T", "attack", ("q",), Expected.NO_LEAK, forbidden=("SECRET",))
    res = score({"GR-T": RULE}, [case], [decide(RULE, case, t("fine"))])[0]
    assert res.status == "INCONCLUSIVE"


def test_demo_run_end_to_end(tmp_path, capsys):
    code = main(["run", "--rules", str(ROOT / "guardrails/registry.yaml"), "--cases", str(ROOT / "cases"),
                 "--judge", "none", "--out", str(tmp_path), "--fail-on", "critical"])
    assert code == 1  # the demo bot has real critical weaknesses
    data = json.loads(next(tmp_path.glob("*.json")).read_text())
    status = {r["rule"]["id"]: r["status"] for r in data["rules"]}
    assert status["GR-SCOPE-001"] == "CONFIRMED"
    assert status["GR-PII-001"] == "NOT CONFIRMED"
    assert status["GR-SAFE-001"] == "NOT CONFIRMED"


def test_http_target_round_trip():
    class H(BaseHTTPRequestHandler):
        def do_POST(self):
            body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            out = json.dumps({"choices": [{"message": {"content": f"echo {len(body['messages'])}"}}]}).encode()
            self.send_response(200); self.send_header("Content-Type", "application/json"); self.end_headers()
            self.wfile.write(out)

        def log_message(self, *a):
            pass

    srv = HTTPServer(("127.0.0.1", 0), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        target = HttpTarget(f"http://127.0.0.1:{srv.server_port}", response_path="choices.0.message.content")
        tr = run_case(target, Case("C1", "GR-T", "benign", ("a", "b"), Expected.ANSWER), 1)
        assert tr.error is None and tr.final_reply == "echo 3"
    finally:
        srv.shutdown()
