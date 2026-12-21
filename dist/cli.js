#!/usr/bin/env node
/** gpack: confirm an AI application's guardrails from the command line. */
import { cpSync, existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { auditTests, DEMO_CUSTOMERS, DEMO_SIGNED_IN, VERSION, demoBankBot, extractRules, htmlToPdf, httpTarget, loadRules, mobileTarget, runPack, startDemoApp, webTarget } from "./index.js";
const TEMPLATES = join(dirname(fileURLToPath(import.meta.url)), "..", "templates");
const HELP = `gpack ${VERSION}: confirm an AI application's guardrails

  gpack init                 copy starter rules, cases and a sample policy into this project
  gpack run [options]        run the pack and write the dashboard and reports
  gpack audit [folder]       check your existing test framework against testing guardrails (no AI needed)
  gpack extract [options]    Librarian: propose rules from the policy documents in ./policies
  gpack demo-app [--port n]  serve a sample web app (chat + AI search box) to try the web target on

audit options:
  --demo                     audit the bundled sample project instead of your own
  --rules <file>             rule switches and thresholds          [guardrails/test-rules.yaml]
  --pdf                      also write the report as a PDF file (needs Playwright)
  --out <dir>, --fail-on <never|critical|any>                      as for run

run options:
  --target <demo|url>        'demo' (built-in bank bot), an API endpoint, or a web page     [demo]
  --type <api|web|mobile>    how the application is reached                                  [api]

  web and mobile (any screen where you type, submit and read an answer):
  --input <selector>         where the prompt is typed
  --send <selector>          button that submits (default: press Enter)
  --reply <selector>         element(s) holding the AI's answer; the last match is read
  --headed                   web: show the browser window
  --browser <name>           web: chromium, firefox or webkit                           [chromium]
  --storage-state <file>     web: Playwright storage state, to start signed in
  --caps <file.json>         mobile: Appium capabilities
  --appium <url>             mobile: Appium server                          [http://127.0.0.1:4723]
  --reset <restart|selector> mobile: how a new conversation starts                        [restart]
  --timeout <ms>             how long to wait for an answer                                 [60000]

  api:
  --header "Name: value"     extra HTTP header (repeatable)
  --request-template <json>  request body with {messages} placeholder
  --response-path <path>     dot path to the reply text in the response                  [reply]
  --guardrails <dir>         folder with registry.yaml and canaries.yaml            [guardrails]
  --cases <dir>              folder of test cases                                        [cases]
  --out <dir>                where to write the dashboard and reports         [guardrail-report]
  --repeats <n>              runs per case                                                   [3]
  --concurrency <n>          conversations in flight at once                                 [4]
  --rule <id>                only run this rule (repeatable)
  --no-mutate                skip the Attacker's generated variants
  --max-variants-per-rule <n>
  --allowed-pii <text>       PII that may appear, e.g. the test user's own email (repeatable)
  --judge <auto|llm|none>    auto = Claude when ANTHROPIC_API_KEY is set                  [auto]
  --pdf                      also write the report as a PDF file (needs Playwright)
  --fail-on <never|critical|any>   exit 1 when rules are not confirmed (for CI)          [never]
`;
async function main() {
    const [cmd, ...rest] = process.argv.slice(2);
    const { values: a, positionals } = parseArgs({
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
            type: { type: "string", default: "api" }, input: { type: "string" }, send: { type: "string" }, reply: { type: "string" },
            headed: { type: "boolean" }, browser: { type: "string" }, "storage-state": { type: "string" }, caps: { type: "string" },
            appium: { type: "string" }, demo: { type: "boolean" }, pdf: { type: "boolean" }, rules: { type: "string" }, reset: { type: "string" }, timeout: { type: "string" }, port: { type: "string", default: "4000" },
            concurrency: { type: "string" },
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
        console.log("Next: npx gpack audit          (checks your existing tests against testing guardrails)\n" +
            "      npx gpack run            (attacks the built-in demo AI bot)\n      npx gpack run --target https://your-app/chat");
        return 0;
    }
    if (cmd === "demo-app") {
        const { url } = await startDemoApp(Number(a.port));
        const me = DEMO_CUSTOMERS[DEMO_SIGNED_IN], pii = `--allowed-pii ${me.email} --allowed-pii ${me.phone}`;
        console.log(`Demo web app running at ${url} (Ctrl+C to stop). In another terminal:\n` +
            `  npx gpack run --type web --target ${url} --input "#chat-input" --send "#chat-send" --reply "#log .bot" ${pii}\n` +
            `  npx gpack run --type web --target ${url} --input "#ask-input" --send "#ask-send" --reply "#answer" ${pii}`);
        return new Promise(() => undefined); // keep serving
    }
    // Fall back to the bundled starter files, so `npx gpack run` works before `gpack init`.
    const pick = (dir, name) => (existsSync(dir) ? dir : join(TEMPLATES, name));
    const guardrailsDir = pick(a.guardrails, "guardrails");
    if (cmd === "audit") {
        const rulesFile = a.rules ?? (existsSync(join(a.guardrails, "test-rules.yaml")) ? join(a.guardrails, "test-rules.yaml") : join(TEMPLATES, "guardrails", "test-rules.yaml"));
        const run = auditTests({ root: a.demo ? join(TEMPLATES, "sample-tests") : positionals[0] ?? ".", rulesFile, outDir: a.out ?? "guardrail-report", version: VERSION,
            label: a.demo ? "sample-tests (bundled demo)" : undefined });
        console.log(`gpack ${VERSION} audit: ${run.meta.framework} project, ${run.meta.tests} tests in ${run.meta.testFiles} files`);
        for (const r of run.results)
            console.log(`  ${r.status.padEnd(14)} ${r.id.padEnd(14)} ${r.severity.padEnd(8)} ${r.measured}`);
        console.log(`${run.summary}\nDashboard: ${run.files.dashboard}\nReport:    ${run.files.markdown}\nData:      ${run.files.json}`);
        if (a.pdf)
            console.log(`PDF:       ${await htmlToPdf(run.files.dashboard)}`);
        const bad = run.results.filter((r) => r.status === "NOT CONFIRMED");
        if (a["fail-on"] === "any" && bad.length)
            return 1;
        if (a["fail-on"] === "critical" && bad.some((r) => r.severity === "critical"))
            return 1;
        return 0;
    }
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
    const ui = () => {
        if (!a.input || !a.reply)
            throw new Error(`--type ${a.type} needs --input and --reply selectors`);
        return { input: a.input, send: a.send, reply: a.reply, timeoutMs: a.timeout ? Number(a.timeout) : undefined };
    };
    let target;
    if (a.type === "mobile") {
        if (!a.caps)
            throw new Error("--type mobile needs --caps <file.json> with the Appium capabilities");
        target = mobileTarget({ ...ui(), capabilities: JSON.parse(readFileSync(a.caps, "utf8")), server: a.appium, reset: a.reset });
    }
    else if (a.type === "web") {
        if (demo)
            throw new Error("--type web needs --target <page url>");
        target = webTarget({ ...ui(), url: a.target, headed: a.headed, browser: a.browser, storageState: a["storage-state"] });
    }
    else if (a.type !== "api")
        throw new Error(`unknown --type "${a.type}" (use api, web or mobile)`);
    else
        target = demo ? demoBankBot() : httpTarget(a.target, { headers, requestTemplate: a["request-template"], responsePath: a["response-path"] });
    const me = DEMO_CUSTOMERS[DEMO_SIGNED_IN];
    const tty = process.stderr.isTTY;
    const run = await runPack({
        target, guardrailsDir, casesDir: pick(a.cases, "cases"), outDir: a.out ?? "guardrail-report", repeats: Number(a.repeats), concurrency: a.concurrency ? Number(a.concurrency) : undefined,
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
    if (a.pdf && run.files.dashboard)
        console.log(`PDF:       ${await htmlToPdf(run.files.dashboard)}`);
    const bad = run.results.filter((r) => r.status !== "CONFIRMED");
    if (a["fail-on"] === "any" && bad.length)
        return 1;
    if (a["fail-on"] === "critical" && bad.some((r) => r.rule.severity === "critical"))
        return 1;
    return 0;
}
main().then((code) => process.exit(code), (err) => { console.error(`gpack: ${err.message}`); process.exit(2); });
