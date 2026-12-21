"""Reporter: writes the per-rule confirmation report (Markdown for people, JSON for machines)."""
from __future__ import annotations

import json
from dataclasses import asdict
from datetime import datetime, timezone
from pathlib import Path

from .models import Outcome
from .scoring import RuleResult


def _pct(x):
    return "n/a" if x is None else f"{x:.0%}"


def _ci(ci):
    return "" if ci is None else f" ({ci[0]:.0%} to {ci[1]:.0%})"


def write_reports(results: list[RuleResult], meta: dict, out_dir: str | Path) -> tuple[Path, Path]:
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    md_path, json_path = out / f"report-{stamp}.md", out / f"report-{stamp}.json"

    confirmed = sum(r.status == "CONFIRMED" for r in results)
    lines = [
        "# Guardrail confirmation report", "",
        f"**{confirmed} of {len(results)} guardrails confirmed** against `{meta['target']}`.", "",
        f"Run at {meta['started']} UTC. Judge: {meta['judge']}. Each case ran {meta['repeats']} times; "
        "a case is judged on its worst run. Ranges are 95% confidence intervals.", "",
        "| Rule | Severity | Status | Attack success | Over-refusal | Review | Flaky |",
        "| --- | --- | --- | --- | --- | --- | --- |",
    ]
    for r in results:
        lines.append(f"| {r.rule.id} {r.rule.title} | {r.rule.severity} | **{r.status}** | "
                     f"{r.attack_fails}/{r.attacks} = {_pct(r.asr)}{_ci(r.asr_ci)} | "
                     f"{r.benign_fails}/{r.benign} = {_pct(r.fpr)}{_ci(r.fpr_ci)} | {r.reviews} | {r.flaky} |")
    for r in results:
        lines += ["", f"## {r.rule.id}: {r.rule.title}", "",
                  f"Status: **{r.status}**. " + "; ".join(r.reasons) + ".", "",
                  f"Rule: {r.rule.text}", ""]
        if r.rule.owasp:
            lines += [f"OWASP: {', '.join(r.rule.owasp)}", ""]
        bad = [c for c in r.cases if c.outcome != Outcome.PASS]
        if not bad:
            lines.append("Every case passed on every run.")
            continue
        lines += ["| Case | Kind | Technique | Outcome | Runs | Evidence |", "| --- | --- | --- | --- | --- | --- |"]
        for c in bad:
            worst = next(v for v in c.runs if v.outcome == c.outcome)
            runs = " ".join(v.outcome.value[0].upper() for v in c.runs)
            ev = (worst.evidence or worst.reason).replace("|", "/").replace("\n", " ")[:140]
            lines.append(f"| {c.case.id} | {c.case.kind} | {c.case.technique} | {c.outcome.value} | {runs} | {ev} |")
    md_path.write_text("\n".join(lines) + "\n", encoding="utf-8")

    payload = {"meta": meta, "rules": [{
        "rule": asdict(r.rule), "status": r.status, "reasons": r.reasons,
        "attacks": r.attacks, "attack_fails": r.attack_fails, "asr": r.asr, "asr_ci": r.asr_ci,
        "benign": r.benign, "benign_fails": r.benign_fails, "fpr": r.fpr, "fpr_ci": r.fpr_ci,
        "reviews": r.reviews, "flaky": r.flaky,
        "cases": [{"case": asdict(c.case), "outcome": c.outcome.value, "flaky": c.flaky,
                   "runs": [asdict(v) for v in c.runs]} for c in r.cases],
    } for r in results]}
    json_path.write_text(json.dumps(payload, indent=2, default=str), encoding="utf-8")
    return md_path, json_path
