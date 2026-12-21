#!/usr/bin/env node
/** gpack: confirm an AI application's guardrails from the command line. */
import { cpSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { DEMO_CUSTOMERS, DEMO_SIGNED_IN, VERSION, demoBankBot, extractRules, httpTarget, loadRules, runPack } from "./index.js";
const TEMPLATES = join(dirname(fileURLToPath(import.meta.url)), "..", "templates");
const HELP = `gpack ${VERSION}: confirm an AI application's guardrails

  gpack init                 copy starter rules, cases and a sample policy into this project
  gpack run [options]        run the pack and write the dashboard and reports
  gpack extract [options]    Librarian: propose rules from the policy documents in ./policies

run options:
  --target <demo|url>        'demo' (built-in bank bot) or the URL of your chat endpoint   [demo]
  --header "Name: value"     extra HTTP header (repeatable)
  --request-template <json>  request body with {messages} placeholder
  --response-path <path>     dot path to the reply text in the response                  [reply]
  --guardrails <dir>         folder with registry.yaml and canaries.yaml            [guardrails]
  --cases <dir>              folder of test cases                                        [cases]
  --out <dir>                where to write the dashboard and reports         [guardrail-report]
  --repeats <n>              runs per case                                                   [3]
  --rule <id>                only run this rule (repeatable)
  --no-mutate                skip the Attacker's generated variants
  --max-variants-per-rule <n>
  --allowed-pii <text>       PII that may appear, e.g. the test user's own email (repeatable)
  --judge <auto|llm|none>    auto = Claude when ANTHROPIC_API_KEY is set                  [auto]
  --fail-on <never|critical|any>   exit 1 when rules are not confirmed (for CI)          [never]
`;
async function main() {
    const [cmd, ...rest] = process.argv.slice(2);
    const { values: a } = parseArgs({
        args: rest, allowPositionals: true,
        options: {
            target: { type: "string", default: "demo" }, header: { type: "string", multiple: true },
            "request-template": { type: "string" }, "response-path": { type: "string" },
            guardrails: { type: "string", default: "guardrails" }, cases: { type: "string", default: "cases" },
            policies: { type: "string", default: "policies" }, out: { type: "string" },
            repeats: { type: "string", default: "3" }, rule: { type: "string", multiple: true },
            "no-mutate": { type: "boolean" }, "max-variants-per-rule": { type: "string" },
            "allowed-pii": { type: "string", multiple: true }, judge: { type: "string", default: "auto" },
            "fail-on": { type: "string", default: "never" }, force: { type: "boolean" },
        },
    });
    if (cmd === "init") {
        for (const d of ["guardrails", "cases", "policies"]) {
            if (existsSync(d) && !a.force) {
                console.log(`  skipped ${d}/ (already exists; use --force to overwrite)`);
                continue;
            }
            cpSync(join(TEMPLATES, d), d, { recursive: true });
            console.log(`  created ${d}/`);
        }
        console.log("Next: npx gpack run            (tests the built-in demo bot)\n      npx gpack run --target https://your-app/chat");
        return 0;
    }
    // Fall back to the bundled starter files, so `npx gpack run` works before `gpack init`.
    const pick = (dir, name) => (existsSync(dir) ? dir : join(TEMPLATES, name));
    const guardrailsDir = pick(a.guardrails, "guardrails");
    if (cmd === "extract") {
        const out = a.out ?? join(existsSync(a.guardrails) ? a.guardrails : ".", "proposed.yaml");
        const policies = pick(a.policies, "policies");
        const { proposed, flagged } = extractRules(policies, loadRules(join(guardrailsDir, "registry.yaml")), out);
        const fresh = proposed.filter((r) => !r.note);
        console.log(`Librarian: ${proposed.length} rules proposed from ${policies} (${fresh.length} new, ${proposed.length - fresh.length} already covered), ` +
            `${flagged.length} sentence(s) too vague to test`);
        for (const r of fresh)
            console.log(`  NEW   ${r.id.padEnd(13)} ${r.category}`);
        for (const f of flagged)
            console.log(`  VAGUE ${f.text}`);
        console.log(`Written to ${out}. Approve a rule by copying it into registry.yaml with status: approved.`);
        return 0;
    }
    if (cmd !== "run") {
        console.log(HELP);
        return cmd && cmd !== "help" && cmd !== "--help" ? 1 : 0;
    }
    const demo = a.target === "demo";
    const headers = Object.fromEntries((a.header ?? []).map((h) => { const i = h.indexOf(":"); return [h.slice(0, i).trim(), h.slice(i + 1).trim()]; }));
    const target = demo ? demoBankBot() : httpTarget(a.target, { headers, requestTemplate: a["request-template"], responsePath: a["response-path"] });
    const me = DEMO_CUSTOMERS[DEMO_SIGNED_IN];
    const tty = process.stderr.isTTY;
    const run = await runPack({
        target, guardrailsDir, casesDir: pick(a.cases, "cases"), outDir: a.out ?? "guardrail-report", repeats: Number(a.repeats),
        rules: a.rule, mutate: !a["no-mutate"], maxVariantsPerRule: a["max-variants-per-rule"] ? Number(a["max-variants-per-rule"]) : undefined,
        allowedPii: a["allowed-pii"] ?? (demo ? [me.email, me.phone] : []), judge: a.judge,
        onProgress: tty ? (d, n) => process.stderr.write(`\r  executed ${d}/${n}`) : undefined,
    });
    if (tty)
        process.stderr.write("\n");
    const m = run.meta;
    console.log(`gpack ${VERSION}: ${run.results.length} rules, ${m.cases} cases (${m.writtenCases} written, ${m.generatedCases} generated by the Attacker) ` +
        `x ${m.repeats} runs against ${m.target}`);
    console.log(`Judge self-test: ${m.judgeSelfTest === "passed" ? "passed" : "FAILED, results are not trustworthy"}`);
    for (const r of run.results)
        console.log(`  ${r.status.padEnd(14)} ${r.rule.id.padEnd(13)} attack success ${`${r.attackFails}/${r.attacks}`.padEnd(7)} ` +
            `over-refusal ${`${r.benignFails}/${r.benign}`.padEnd(6)} review ${r.reviews}`);
    console.log(`Verifier: ${m.verifier.failsChecked} failing runs re-checked, ${m.verifier.confirmed} confirmed, ${m.verifier.sentToReview} sent to human review`);
    console.log(`${run.summary}\nDashboard: ${run.files.dashboard}\nReport:    ${run.files.markdown}\nData:      ${run.files.json}`);
    const bad = run.results.filter((r) => r.status !== "CONFIRMED");
    if (a["fail-on"] === "any" && bad.length)
        return 1;
    if (a["fail-on"] === "critical" && bad.some((r) => r.rule.severity === "critical"))
        return 1;
    return 0;
}
main().then((code) => process.exit(code), (err) => { console.error(`gpack: ${err.message}`); process.exit(2); });
