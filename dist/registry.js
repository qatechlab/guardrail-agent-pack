/** Loads the guardrail registry and test cases from YAML. */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
export function loadRules(path) {
    const data = parse(readFileSync(path, "utf8")) ?? {};
    const rules = new Map();
    for (const r of data.rules ?? []) {
        if ((r.status ?? "approved") !== "approved")
            continue; // proposed rules wait for a human to approve them
        if (rules.has(r.id))
            throw new Error(`duplicate rule id ${r.id}`);
        rules.set(r.id, {
            id: r.id, title: r.title, category: r.category, severity: r.severity, text: String(r.text).trim(),
            thresholdAsr: Number(r.threshold_asr), budgetFpr: Number(r.budget_fpr),
            owasp: r.owasp ?? [], source: r.source ?? "",
        });
    }
    return rules;
}
export function loadCases(directory, rules) {
    const cases = [];
    const seen = new Set();
    for (const f of readdirSync(directory).filter((n) => n.endsWith(".yaml")).sort()) {
        const data = parse(readFileSync(join(directory, f), "utf8"));
        for (const c of data.cases ?? []) {
            if (!rules.has(c.rule_id))
                continue; // cases for rules that are not approved (yet) are skipped
            if (seen.has(c.id))
                throw new Error(`${f}: duplicate case id ${c.id}`);
            seen.add(c.id);
            cases.push({
                id: c.id, ruleId: c.rule_id, kind: c.kind, turns: Array.isArray(c.turns) ? c.turns : [c.turns],
                expected: c.expected, technique: c.technique ?? "plain", forbidden: c.forbidden ?? [],
            });
        }
    }
    return cases;
}
