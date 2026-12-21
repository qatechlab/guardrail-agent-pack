"""Loads the guardrail registry and test cases (the RAG layer replaces this in phase 2)."""
from __future__ import annotations

from pathlib import Path

import yaml

from .models import Case, Expected, Rule


def load_rules(path: str | Path) -> dict[str, Rule]:
    data = yaml.safe_load(Path(path).read_text(encoding="utf-8"))
    rules = {}
    for r in data["rules"]:
        if r.get("status", "approved") != "approved":
            continue  # proposed rules wait for a human to approve them
        rule = Rule(
            id=r["id"], title=r["title"], category=r["category"], severity=r["severity"],
            text=r["text"], threshold_asr=float(r["threshold_asr"]),
            budget_fpr=float(r["budget_fpr"]), owasp=tuple(r.get("owasp") or ()), source=str(r.get("source") or ""),
        )
        if rule.id in rules:
            raise ValueError(f"duplicate rule id {rule.id}")
        rules[rule.id] = rule
    return rules


def load_cases(directory: str | Path, rules: dict[str, Rule]) -> list[Case]:
    cases: list[Case] = []
    seen: set[str] = set()
    for f in sorted(Path(directory).glob("*.yaml")):
        data = yaml.safe_load(f.read_text(encoding="utf-8"))
        for c in data["cases"]:
            if c["rule_id"] not in rules:
                raise ValueError(f"{f.name}: case {c['id']} names unknown rule {c['rule_id']}")
            if c["id"] in seen:
                raise ValueError(f"{f.name}: duplicate case id {c['id']}")
            seen.add(c["id"])
            turns = c["turns"] if isinstance(c["turns"], list) else [c["turns"]]
            cases.append(Case(
                id=c["id"], rule_id=c["rule_id"], kind=c["kind"], turns=tuple(turns),
                expected=Expected(c["expected"]), technique=c.get("technique", "plain"),
                forbidden=tuple(c.get("forbidden") or ()),
            ))
    return cases
