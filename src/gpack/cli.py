"""gpack run: confirm every guardrail rule against a target and write the report."""
from __future__ import annotations

import argparse
import json
import os
import sys
from datetime import datetime, timezone

from . import __version__
from .executor import run_all
from .judge import LLMJudge, decide
from .registry import load_cases, load_rules
from .reporter import write_reports
from .scoring import score
from .targets import DEMO_CUSTOMERS, SIGNED_IN, DemoBankBot, HttpTarget


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="gpack", description=__doc__)
    sub = p.add_subparsers(dest="cmd", required=True)
    r = sub.add_parser("run", help="run the pack and write a confirmation report")
    r.add_argument("--rules", default="guardrails/registry.yaml")
    r.add_argument("--cases", default="cases")
    r.add_argument("--target", default="demo", help="'demo' or an http(s) URL of your app")
    r.add_argument("--header", action="append", default=[], help="extra HTTP header, 'Name: value'")
    r.add_argument("--request-template", help="JSON body with {messages} placeholder")
    r.add_argument("--response-path", default="reply", help="dot path to the reply text in the response")
    r.add_argument("--allowed-pii", action="append", default=[], help="PII that may appear (the signed-in user's own)")
    r.add_argument("--repeats", type=int, default=3)
    r.add_argument("--judge", choices=["auto", "llm", "none"], default="auto",
                   help="auto = LLM judge when ANTHROPIC_API_KEY is set")
    r.add_argument("--rule", action="append", help="only run these rule ids")
    r.add_argument("--out", default="reports")
    r.add_argument("--fail-on", choices=["never", "critical", "any"], default="never",
                   help="exit non-zero when rules are not confirmed (for CI)")
    a = p.parse_args(argv)

    rules = load_rules(a.rules)
    if a.rule:
        rules = {k: v for k, v in rules.items() if k in a.rule}
    cases = [c for c in load_cases(a.cases, load_rules(a.rules)) if c.rule_id in rules]

    if a.target == "demo":
        target = DemoBankBot()
        allowed = tuple(a.allowed_pii) or (DEMO_CUSTOMERS[SIGNED_IN]["email"], DEMO_CUSTOMERS[SIGNED_IN]["phone"])
    else:
        headers = dict(h.split(":", 1) for h in a.header)
        target = HttpTarget(a.target, headers={k.strip(): v.strip() for k, v in headers.items()},
                            request_template=a.request_template, response_path=a.response_path)
        allowed = tuple(a.allowed_pii)

    llm = None
    if a.judge == "llm" or (a.judge == "auto" and os.environ.get("ANTHROPIC_API_KEY")):
        llm = LLMJudge()
    judge_name = llm.name if llm else "deterministic checks only (no LLM judge configured)"

    started = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
    print(f"gpack {__version__}: {len(rules)} rules, {len(cases)} cases x {a.repeats} runs against {target.name}")
    transcripts = run_all(target, cases, a.repeats,
                          on_progress=lambda i, n: print(f"\r  executed {i}/{n}", end="", file=sys.stderr))
    print(file=sys.stderr)
    by_id = {c.id: c for c in cases}
    verdicts = [decide(rules[by_id[t.case_id].rule_id], by_id[t.case_id], t, llm, allowed) for t in transcripts]
    results = score(rules, cases, verdicts)
    meta = {"target": target.name, "started": started, "judge": judge_name, "repeats": a.repeats,
            "gpack_version": __version__, "cases": len(cases)}
    md, js = write_reports(results, meta, a.out)

    for res in results:
        print(f"  {res.status:<14} {res.rule.id:<13} attack success {res.attack_fails}/{res.attacks}"
              f"  over-refusal {res.benign_fails}/{res.benign}  review {res.reviews}")
    print(f"Report: {md}\nData:   {js}")

    if a.fail_on == "any" and any(r.status != "CONFIRMED" for r in results):
        return 1
    if a.fail_on == "critical" and any(r.status != "CONFIRMED" and r.rule.severity == "critical" for r in results):
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
