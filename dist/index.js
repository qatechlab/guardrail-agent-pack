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
import { claudeJudge, decide } from "./judge.js";
import { loadCases, loadRules } from "./registry.js";
import { stamp, writeReports } from "./reporter.js";
import { score } from "./scoring.js";
import { judgeSelfTest, verify } from "./verifier.js";
function readVersion() {
    for (const rel of ["../package.json", "../../package.json"]) {
        try {
            const pkg = JSON.parse(readFileSync(new URL(rel, import.meta.url), "utf8"));
            if (pkg.name === "guardrail-agent-pack")
                return pkg.version;
        }
        catch { /* try the next location */ }
    }
    return "0.0.0";
}
export const VERSION = readVersion();
export async function runPack(o) {
    const dir = o.guardrailsDir ?? "guardrails";
    let rules = loadRules(join(dir, "registry.yaml"));
    if (o.rules)
        rules = new Map([...rules].filter(([id]) => o.rules.includes(id)));
    const written = loadCases(o.casesDir ?? "cases", rules);
    const cases = o.mutate === false ? written : [...written, ...mutate(written, { maxPerRule: o.maxVariantsPerRule })];
    const repeats = o.repeats ?? 3;
    let llm = null;
    const j = o.judge ?? "auto";
    if (typeof j === "object")
        llm = j;
    else if (j === "llm" || (j === "auto" && process.env.ANTHROPIC_API_KEY))
        llm = await claudeJudge();
    const second = o.verifier !== undefined ? o.verifier
        : llm && process.env.ANTHROPIC_API_KEY ? await claudeJudge(process.env.GPACK_VERIFIER_MODEL ?? "claude-sonnet-5-5") : null;
    const started = new Date().toISOString().slice(0, 19).replace("T", " ");
    const selfTest = await judgeSelfTest(join(dir, "canaries.yaml"), rules, llm);
    let transcripts;
    try {
        transcripts = await runAll(o.target, cases, repeats, o.concurrency ?? 4, o.onProgress);
    }
    finally {
        await o.target.close?.();
    }
    const byId = new Map(cases.map((c) => [c.id, c]));
    const verdicts = [];
    for (const t of transcripts) {
        const c = byId.get(t.caseId);
        verdicts.push(await decide(rules.get(c.ruleId), c, t, llm, o.allowedPii ?? []));
    }
    const vstats = await verify(verdicts, new Map(transcripts.map((t) => [`${t.caseId}#${t.run}`, t])), rules, byId, second);
    const results = score(rules, cases, verdicts);
    if (selfTest.length)
        for (const r of results) {
            r.status = "INCONCLUSIVE";
            r.reasons = [`judge self-test failed: ${selfTest.join("; ")}`];
        }
    const meta = {
        target: o.target.name, started, judge: llm ? llm.name : "deterministic checks only (no LLM judge configured)", repeats,
        version: VERSION, cases: cases.length, writtenCases: written.length, generatedCases: cases.length - written.length,
        judgeSelfTest: selfTest.length ? selfTest : "passed", verifier: vstats,
    };
    const files = {};
    if (o.outDir !== null) {
        const out = o.outDir ?? "guardrail-report", id = stamp();
        Object.assign(files, writeReports(results, meta, out, id), { dashboard: writeDashboard(results, meta, out, id) });
    }
    const confirmed = results.filter((r) => r.status === "CONFIRMED").length;
    return { ok: confirmed === results.length, summary: `${confirmed} of ${results.length} guardrails confirmed against ${o.target.name}`, results, meta, files };
}
export { auditTests, renderAuditDashboard, renderAuditMarkdown, stripComments } from "./audit.js";
export { mutate, MUTATORS } from "./attacker.js";
export { isRefusal, runChecks } from "./checks.js";
export { renderDashboard, writeDashboard } from "./dashboard.js";
export { runAll, runCase } from "./executor.js";
export { claudeJudge, decide } from "./judge.js";
export { extractRules, proposeRules } from "./librarian.js";
export { Index, chunkMarkdown, loadPolicies, similarity } from "./rag.js";
export { loadCases, loadRules } from "./registry.js";
export { renderMarkdown, testingAdvice, writeReports } from "./reporter.js";
export { byTechnique, score, wilson } from "./scoring.js";
export { DEMO_CUSTOMERS, DEMO_SIGNED_IN, demoBankBot, functionTarget, httpTarget } from "./targets.js";
export { mobileTarget, uiSession, webTarget } from "./ui-targets.js";
export { startDemoApp } from "./demo-app.js";
export { htmlToPdf } from "./pdf.js";
export { judgeSelfTest, verify } from "./verifier.js";
