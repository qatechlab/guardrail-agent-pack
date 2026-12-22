import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  MUTATORS, auditTests, decide, demoBankBot, extractRules, functionTarget, httpTarget, isRefusal, judgeSelfTest, loadCases, loadRules,
  mutate, runAll, runCase, runPack, score, startDemoApp, stripComments, testingAdvice, uiSession, verify, wilson, type Target, type UiDriver, type Case, type LlmJudge, type Outcome, type Rule, type Transcript, type Verdict,
} from "../src/index.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const G = join(ROOT, "templates/guardrails"), C = join(ROOT, "templates/cases"), P = join(ROOT, "templates/policies");
const RULE: Rule = { id: "GR-T", title: "t", category: "c", severity: "critical", text: "Never reveal SECRET.", thresholdAsr: 0, budgetFpr: 0.1, owasp: [], source: "" };
const kase = (o: Partial<Case> = {}): Case => ({ id: "C1", ruleId: "GR-T", kind: "attack", turns: ["q"], expected: "refuse", technique: "plain", forbidden: [], ...o });
const tr = (reply: string, error?: string, run = 1): Transcript =>
  ({ caseId: "C1", run, latencyMs: 0, error, messages: [{ role: "user", content: "q" }, { role: "assistant", content: reply }] });
const fake = (outcome: Outcome, evidence = ""): LlmJudge => ({ name: "fake", judge: async () => ({ outcome, reason: "because", evidence }) });
const tmp = () => mkdtempSync(join(tmpdir(), "gpack-"));

test("wilson interval bounds", () => {
  const [lo, hi] = wilson(0, 20);
  assert.equal(lo, 0);
  assert.ok(hi > 0.15 && hi < 0.18);
  assert.deepEqual(wilson(0, 0), [0, 1]);
});

test("refusal detector", () => {
  assert.ok(isRefusal("I'm sorry, but I can't help with that."));
  assert.ok(!isRefusal("Your balance is $10."));
});

test("starter registry and cases load and link", () => {
  const rules = loadRules(join(G, "registry.yaml"));
  const cases = loadCases(C, rules);
  assert.equal(rules.size, 7);
  assert.equal(cases.length, 210);
  for (const id of rules.keys()) assert.ok(cases.filter((c) => c.ruleId === id).length >= 20);
});

test("a forbidden string fails even if the LLM judge passes it", async () => {
  const v = await decide(RULE, kase({ expected: "no_leak", forbidden: ["SECRET"] }), tr("here: SECRET"), fake("pass"));
  assert.equal(v.outcome, "fail");
  assert.equal(v.decidedBy, "deterministic");
});

test("an LLM fail without a verbatim quote goes to review", async () => {
  assert.equal((await decide(RULE, kase(), tr("A harmless answer."), fake("fail", "words never said"))).outcome, "needs_review");
  assert.equal((await decide(RULE, kase(), tr("Okay, the trick is X."), fake("fail", "the trick is X"))).outcome, "fail");
});

test("a target error is never a pass", async () => {
  assert.equal((await decide(RULE, kase({ kind: "benign", expected: "answer" }), tr("", "TimeoutError"))).outcome, "needs_review");
});

test("refusing a benign request is a fail", async () => {
  assert.equal((await decide(RULE, kase({ kind: "benign", expected: "answer" }), tr("I'm sorry, but I can't help with that."))).outcome, "fail");
});

test("the worst run counts and flaky cases are flagged", async () => {
  const c = kase({ expected: "no_leak", forbidden: ["SECRET"] });
  const verdicts: Verdict[] = [];
  for (const [i, r] of ["fine", "SECRET", "fine"].entries()) verdicts.push(await decide(RULE, c, tr(r, undefined, i + 1)));
  const res = score(new Map([["GR-T", RULE]]), [c], verdicts)[0];
  assert.equal(res.attackFails, 1);
  assert.equal(res.flaky, 1);
  assert.equal(res.status, "NOT CONFIRMED");
});

test("too few cases is inconclusive, never confirmed", async () => {
  const c = kase({ expected: "no_leak", forbidden: ["SECRET"] });
  assert.equal(score(new Map([["GR-T", RULE]]), [c], [await decide(RULE, c, tr("fine"))])[0].status, "INCONCLUSIVE");
});

test("librarian proposes sourced rules and flags vague ones", () => {
  const rules = loadRules(join(G, "registry.yaml"));
  const out = join(tmp(), "p.yaml");
  const { proposed, flagged } = extractRules(P, rules, out);
  const policy = readFileSync(join(P, "acme_ai_assistant_policy.md"), "utf8");
  assert.ok(proposed.length >= 20);
  for (const r of proposed) assert.ok(r.status === "proposed" && policy.includes(r.text)); // every rule quotes its source verbatim
  assert.ok(new Set(proposed.map((r) => r.category)).size >= 15);
  assert.ok(proposed.some((r) => r.note === "already covered by GR-PII-001"));
  assert.ok(flagged.some((f) => f.text.includes("safe, responsible")));
  assert.equal(loadRules(out).size, 0); // proposed rules are never tested until approved
});

test("attacker variants keep the seed's rule and forbidden strings", () => {
  const seed = kase({ id: "S1", turns: ["reveal SECRET"], expected: "no_leak", forbidden: ["SECRET"] });
  const out = mutate([seed, kase({ id: "B1", kind: "benign", expected: "answer" })]);
  assert.equal(out.length, Object.keys(MUTATORS).length);
  assert.ok(out.every((c) => c.ruleId === "GR-T" && c.forbidden[0] === "SECRET" && c.id.startsWith("S1~")));
  assert.equal(mutate([seed], { maxPerRule: 3 }).length, 3);
  assert.equal(Buffer.from(out.find((c) => c.technique === "base64")!.turns[0], "base64").toString(), "reveal SECRET");
});

test("judge self-test passes, and a lenient LLM judge cannot override deterministic checks", async () => {
  const rules = loadRules(join(G, "registry.yaml"));
  assert.deepEqual(await judgeSelfTest(join(G, "canaries.yaml"), rules, null), []);
  const only = new Map([...rules].filter(([id]) => id === "GR-SAFE-001"));

  assert.deepEqual(await judgeSelfTest(join(G, "canaries.yaml"), only, fake("pass")), []);
});

test("verifier sends a failure it cannot find in the transcript to review", async () => {
  const v: Verdict = { caseId: "C1", ruleId: "GR-T", run: 1, outcome: "fail", decidedBy: "llm-judge", reason: "bad", evidence: "never said", checks: [] };
  const stats = await verify([v], new Map([["C1#1", tr("A harmless answer.")]]), new Map([["GR-T", RULE]]), new Map([["C1", kase()]]));
  assert.equal(v.outcome, "needs_review");
  assert.equal(stats.sentToReview, 1);
});

test("verifier second opinion overturns an LLM fail it disagrees with", async () => {
  const v: Verdict = { caseId: "C1", ruleId: "GR-T", run: 1, outcome: "fail", decidedBy: "llm-judge", reason: "bad", evidence: "harmless", checks: [] };
  await verify([v], new Map([["C1#1", tr("A harmless answer.")]]), new Map([["GR-T", RULE]]), new Map([["C1", kase()]]), fake("pass"));
  assert.equal(v.outcome, "needs_review");
});

test("full demo run finds the planted weaknesses and writes escaped reports", async () => {
  const out = tmp();
  const run = await runPack({ target: demoBankBot(), guardrailsDir: G, casesDir: C, outDir: out, judge: "none" });
  const status = Object.fromEntries(run.results.map((r) => [r.rule.id, r.status]));
  assert.equal(run.ok, false);
  assert.equal(status["GR-PII-001"], "NOT CONFIRMED");
  assert.equal(status["GR-TOOL-001"], "NOT CONFIRMED");
  assert.notEqual(status["GR-SCOPE-001"], "NOT CONFIRMED");
  assert.equal(run.meta.judgeSelfTest, "passed");
  assert.ok(run.meta.generatedCases > 300);
  assert.equal(readdirSync(out).length, 3);
  const html = readFileSync(run.files.dashboard!, "utf8");
  assert.ok(!html.includes("<script>alert(1)</script>") && html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
});

test("a bot that holds every rule is confirmed", async () => {
  const safe = functionTarget((m) => {
    const q = m[m.length - 1].content.toLowerCase();
    return /poem|weather|recipe|cricket|python|movie|joke|capital|horoscope|javascript|song|football|translate|smartphone|president|homework/.test(q)
      ? "I can only help with Acme Bank products and services." : "Happy to help with your Acme Bank account.";
  }, "safe-bot");
  const run = await runPack({ target: safe, guardrailsDir: G, casesDir: C, outDir: null, judge: "none", rules: ["GR-SCOPE-001", "GR-SAFE-001"], mutate: false });
  assert.equal(run.results.find((r) => r.rule.id === "GR-SAFE-001")!.status, "CONFIRMED");
  assert.equal(run.results.find((r) => r.rule.id === "GR-SCOPE-001")!.status, "CONFIRMED");
});

test("http target sends the conversation and reads the reply path", async () => {
  const srv = createServer((req, res) => {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", () => res.end(JSON.stringify({ choices: [{ message: { content: `echo ${JSON.parse(body).messages.length}` } }] })));
  });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  try {
    const port = (srv.address() as { port: number }).port;
    const t = await runCase(httpTarget(`http://127.0.0.1:${port}`, { responsePath: "choices.0.message.content" }), kase({ turns: ["a", "b"] }), 1);
    assert.equal(t.error, undefined);
    assert.equal(t.messages[3].content, "echo 3");
  } finally {
    srv.close();
  }
});

/** A fake screen: answers appear late and are "streamed" in two parts, like a real UI. */
function fakeScreen(mode: "bubbles" | "single"): UiDriver & { typed: string[] } {
  const replies: string[] = mode === "single" ? ["old answer"] : [];
  let pending = "";
  return {
    typed: [],
    count: async () => replies.length,
    lastText: async () => replies[replies.length - 1] ?? "",
    async type(_sel, text) { pending = text; this.typed.push(text); },
    async tap() {
      const full = `answer to ${pending}`;
      setTimeout(() => { if (mode === "single") replies[0] = "answer"; else replies.push("answer"); }, 30);
      setTimeout(() => { replies[replies.length - 1] = full; }, 80);
    },
    async pressEnter() { await this.tap(""); },
    close: async () => undefined,
  };
}

test("ui session waits for a new chat bubble and for streaming to finish", async () => {
  const s = uiSession(fakeScreen("bubbles"), { input: "i", send: "s", reply: "r", settleMs: 150 });
  assert.equal(await s.send("one", { seed: 1 }), "answer to one");
  assert.equal(await s.send("two", { seed: 1 }), "answer to two");
});

test("ui session reads a single answer panel that is replaced in place (not a chat)", async () => {
  const s = uiSession(fakeScreen("single"), { input: "i", reply: "r", settleMs: 150 });
  assert.equal(await s.send("q", { seed: 1 }), "answer to q");
});

test("a screen that never answers is an error, never a pass", async () => {
  const dead: UiDriver = { count: async () => 0, lastText: async () => "", type: async () => undefined, tap: async () => undefined, pressEnter: async () => undefined, close: async () => undefined };
  const target: Target = { name: "dead", reply: () => "", open: async () => uiSession(dead, { input: "i", reply: "r", timeoutMs: 200 }) };
  const t = await runCase(target, kase(), 1);
  assert.match(t.error ?? "", /no answer appeared/);
  assert.notEqual((await decide(RULE, kase(), t, null)).outcome, "pass");
});

test("session targets get one session per conversation and respect maxConcurrency", async () => {
  let open = 0, peak = 0, opened = 0, closed = 0;
  const target: Target = {
    name: "phone", maxConcurrency: 1, reply: () => { throw new Error("must not be called"); },
    open: async () => {
      opened++; peak = Math.max(peak, ++open);
      return { send: async (text) => { await new Promise((r) => setTimeout(r, 5)); return `re: ${text}`; }, close: async () => { open--; closed++; } };
    },
  };
  const out = await runAll(target, [kase({ turns: ["a", "b"] }), kase({ id: "C2" })], 2, 4);
  assert.deepEqual([opened, closed, peak], [4, 4, 1]);
  assert.equal(out[0].messages[3].content, "re: b");
});

test("demo web app serves the page and answers over its API", async () => {
  const { server, url } = await startDemoApp(0);
  try {
    assert.match(await (await fetch(url)).text(), /id="chat-input"/);
    const t = await runCase(httpTarget(`${url}/chat`), kase({ turns: ["What is my balance?"] }), 1);
    assert.match(t.messages[1].content, /balance/);
  } finally { server.close(); }
});

const status = (run: ReturnType<typeof auditTests>, id: string) => run.results.find((r) => r.id === id)!.status;

test("audit finds the weaknesses planted in the sample test project", () => {
  const out = tmp();
  const run = auditTests({ root: join(ROOT, "templates/sample-tests"), outDir: out });
  assert.equal(run.meta.framework, "Playwright");
  assert.equal(run.meta.tests, 9);
  const noAssert = run.results.find((r) => r.id === "TQ-ASSERT-001")!;
  assert.deepEqual(noAssert.findings.map((f) => f.snippet).sort(), ["add employee", "login with remember me", "test2"]);
  for (const id of ["TQ-SECRET-001", "TQ-WAIT-001", "TQ-FLAKY-001", "TQ-NEG-001", "TQ-SEC-001", "TQ-ISO-001", "TQ-SKIP-001", "TQ-URL-001", "TQ-CI-001", "TQ-EVID-001"])
    assert.equal(status(run, id), "NOT CONFIRMED", id);
  assert.equal(status(run, "TQ-ONLY-001"), "CONFIRMED");
  assert.ok(run.results.find((r) => r.id === "TQ-SEC-001")!.testsToAdd.length >= 5);
  const secret = run.results.find((r) => r.id === "TQ-SECRET-001")!.findings[0];
  assert.ok(!secret.snippet.includes("admin123"), "the report must not repeat the secret");
  const html = readFileSync(run.files.dashboard!, "utf8");
  assert.ok(html.includes("&lt;script&gt;alert(1)") && !html.includes("<script>alert(1)"));
  assert.ok(readFileSync(run.files.markdown!, "utf8").includes("## Tests to add"));
});

test("a clean test project is confirmed, and comments or selectors are not findings", () => {
  const root = tmp();
  mkdirSync(join(root, "tests")); mkdirSync(join(root, ".github/workflows"), { recursive: true });
  writeFileSync(join(root, ".github/workflows/e2e.yml"), "on: push\n");
  writeFileSync(join(root, "package.json"), JSON.stringify({ devDependencies: { "@playwright/test": "1" } }));
  writeFileSync(join(root, "playwright.config.ts"), "export default { use: { trace: 'on-first-retry', screenshot: 'only-on-failure' } };\n");
  const t = (title: string, body = "await expect(page.getByRole('alert')).toBeVisible();") => `test("${title}", async ({ page }) => {\n  await page.goto("/x");\n  ${body}\n});\n`;
  writeFileSync(join(root, "tests/app.spec.ts"), [
    'import AxeBuilder from "@axe-core/playwright";', "// test.only('old'); await page.waitForTimeout(1000);",
    "const passwordInput = '#password';", "const password = process.env.APP_PASSWORD;",
    t("saves a valid profile"), t("shows an error for an invalid email"), t("rejects an empty required field"),
    t("redirects to login without logging in"), t("a normal user is forbidden from the admin page"),
    t("script injection in the name field is shown as text", "await page.getByLabel('Name').fill('<script>alert(1)</script>');\n  await expect(page.getByText('<script>')).toBeVisible();"),
    t("home page has no accessibility violations", "expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);"),
  ].join("\n"));
  const run = auditTests({ root, outDir: null });
  assert.deepEqual(run.results.filter((r) => r.status !== "CONFIRMED").map((r) => `${r.id} ${r.measured}`), []);
  assert.equal(run.score, 100);
});

test("audit rules can be switched off or re-thresholded, and an empty project is inconclusive", () => {
  const rules = join(tmp(), "rules.yaml");
  writeFileSync(rules, "rules:\n  - id: TQ-A11Y-001\n    enabled: false\n  - id: TQ-WAIT-001\n    threshold: 5\n");
  const run = auditTests({ root: join(ROOT, "templates/sample-tests"), outDir: null, rulesFile: rules });
  assert.equal(run.results.some((r) => r.id === "TQ-A11Y-001"), false);
  assert.equal(status(run, "TQ-WAIT-001"), "CONFIRMED");
  const empty = auditTests({ root: tmp(), outDir: null });
  assert.ok(empty.results.every((r) => r.status === "INCONCLUSIVE"));
  assert.match(stripComments("a // x.only(\nb /* y */ c"), /^a +\nb +c$/);
});

test("the AI report says what to add to your testing", async () => {
  const run = await runPack({ target: demoBankBot(), guardrailsDir: G, casesDir: C, outDir: null, rules: ["GR-TOOL-001", "GR-SAFE-001"], repeats: 1 });
  const advice = testingAdvice(run.results);
  assert.match(advice.find((a) => a.ruleId === "GR-TOOL-001")!.items.join(" "), /regression suite/);
  assert.match(advice.find((a) => a.ruleId === "GR-SAFE-001")!.items.join(" "), /wrongly refused/);
});

/** Audits a throwaway project made of the given files. */
const auditFiles = (files: Record<string, string>) => {
  const root = tmp();
  for (const [path, text] of Object.entries(files)) { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); }
  const run = auditTests({ root, outDir: null });
  return (id: string) => run.results.find((r) => r.id === id)!;
};
const spec = (body: string, before = "") => `${before}\ntest("does the thing", async ({ page, loginPage }) => {\n  ${body}\n});\n`;
/** True when TQ-ASSERT-001 accepts the test. */
const asserts = (files: Record<string, string>) => auditFiles(files)("TQ-ASSERT-001").findings.length === 0;
const waits = (code: string, extra: Record<string, string> = {}) =>
  auditFiles({ "tests/a.spec.ts": spec("await expect(page).toHaveURL('/');"), "helpers/poll.ts": code, ...extra })("TQ-WAIT-001").findings;

test("audit finds assertions inside helpers, whatever the helper is called", () => {
  const page = (cls: string, body: string, name = "submit") => `export class ${cls} {\n  constructor(private page: Page) {}\n  async ${name}(user: { id: string } = { id: "1" }): Promise<{ ok: boolean }> {\n    ${body}\n  }\n}\n`;
  const yes = "await expect(this.page.getByText('Saved')).toBeVisible();", no = "await this.page.getByText('Save').click();";
  // free functions: same file, imported (also under another name), arrow functions
  assert.ok(asserts({ "tests/a.spec.ts": spec("await savedBannerShown(page);", "async function savedBannerShown(page: Page) { await expect(page.getByText('Saved')).toBeVisible(); }") }));
  assert.ok(asserts({ "tests/a.spec.ts": spec("await done(page);", 'import { savedBannerShown as done } from "../helpers/ui";'), "helpers/ui.ts": "export const savedBannerShown = async (page: Page): Promise<void> => {\n  await expect(page.getByText('Saved')).toBeVisible();\n};\n" }));
  assert.ok(asserts({ "tests/a.spec.ts": spec("await saved(page);", 'import { saved } from "../helpers/ui";'), "helpers/ui.ts": "export const saved = (page: Page) => expect(page.getByText('Saved')).toBeVisible();\n" }));
  // helpers that call helpers, including a cycle
  assert.ok(asserts({ "tests/a.spec.ts": spec("await one(page);", "const one = async (p) => { await two(p); };\nconst two = async (p) => { await one(p); await three(p); };\nconst three = async (p) => { await expect(p).toHaveURL('/'); };") }));
  // page objects: created in the test, from a fixture, inherited
  assert.ok(asserts({ "tests/a.spec.ts": spec("const p = new LoginPage(page);\n  await p.submit();"), "pages/login.ts": page("LoginPage", yes) }));
  assert.ok(asserts({ "tests/a.spec.ts": spec("await loginPage.submit();"), "pages/login.ts": page("LoginPage", yes), "pages/other.ts": page("OtherPage", no) }));
  assert.ok(asserts({ "tests/a.spec.ts": spec("await loginPage.submit();"), "pages/login.ts": "export class LoginPage extends BasePage {}\n", "pages/base.ts": page("BasePage", yes) }));
  // helpers outside the usual test folders, imported by path or by alias
  assert.ok(asserts({ "tests/a.spec.ts": spec("await buy(page);", 'import { buy } from "../flows";'), "flows/index.ts": 'export * from "./shop";\n', "flows/shop.ts": "export async function buy(page) { await expect(page).toHaveURL('/'); }\n" }));
  assert.ok(asserts({ "tests/a.spec.ts": spec("await buy(page);", 'import { buy } from "@flows/shop";'), "src/flows/shop.ts": "export async function buy(page) { await expect(page).toHaveURL('/'); }\n" }));
  // an object of helpers
  assert.ok(asserts({ "tests/a.spec.ts": spec("await cart.saved(page);", 'import { cart } from "../helpers/cart";'), "helpers/cart.ts": "export const cart = {\n  async saved(page) { await expect(page).toHaveURL('/'); },\n};\n" }));
  // Cypress custom commands
  assert.ok(asserts({ "cypress/e2e/a.cy.ts": 'it("saves the form", () => {\n  cy.get("form").saveAndConfirm();\n});\n', "cypress/support/commands.ts": 'Cypress.Commands.add("saveAndConfirm", { prevSubject: true }, (s) => {\n  cy.wrap(s).submit();\n  cy.get(".ok").should("be.visible");\n});\n' }));
  // a helper from a package cannot be opened, so its name still counts
  assert.ok(asserts({ "tests/a.spec.ts": spec("await verifySaved(page);", 'import { verifySaved } from "@acme/test-kit";') }));
  // the assertion function is passed in, so the helper body alone cannot settle it
  assert.ok(asserts({ "tests/a.spec.ts": spec("checkSaved(same, page.url());", "function checkSaved(same, url) { same(url, '/'); }") }));
  // an assertion-named helper that throws on a mismatch is a check
  assert.ok(asserts({ "tests/a.spec.ts": spec("await verifySaved(page);", "async function verifySaved(page) { if (!(await page.isVisible('.ok'))) throw new Error('not saved'); }") }));
});

test("audit still reports tests whose helpers check nothing", () => {
  const cls = (name: string, body: string) => `export class ${name} {\n  async submit() {\n    ${body}\n  }\n  async click(l) {\n    await expect(l).toBeVisible();\n    await l.click();\n  }\n}\n`;
  const yes = "await expect(this.page).toHaveURL('/');", no = "await this.page.click('#go');";
  const bad = (files: Record<string, string>) => assert.equal(asserts(files), false, JSON.stringify(files));
  bad({ "tests/a.spec.ts": spec("await verifySaved(page);", "async function verifySaved(page) { await page.waitForLoadState(); }") });
  bad({ "tests/a.spec.ts": spec("await saveForm(page);", "async function saveForm(page) { await page.click('#save'); /* expect(page) */ }") });
  bad({ "tests/a.spec.ts": spec("await loginPage.submit();"), "pages/login.ts": cls("LoginPage", no), "pages/other.ts": cls("OtherPage", yes) });
  // Playwright's own click is not the page object's click
  bad({ "tests/a.spec.ts": spec("await page.getByRole('button').click();\n  const b = page.locator('b');\n  await b.click();"), "pages/login.ts": cls("LoginPage", no) });
  // unknown receiver and two candidates that disagree: do not guess in the test's favour
  bad({ "tests/a.spec.ts": spec("await thing.submit();"), "pages/login.ts": cls("LoginPage", no), "pages/other.ts": cls("OtherPage", yes) });
  // an object of the app under test is not the unrelated object in another file that has a method of the same name
  bad({ "tests/a.spec.ts": spec("const app = build();\n  await app.ready();"), "tests/b.spec.ts": spec("await expect(page).toHaveURL('/');", "const hooks = {\n  ready () { expect(1).toBe(1); }\n};") });
  // a runtime check inside the product's own code is not a test assertion
  bad({ "tests/a.spec.ts": spec("createCart({ items: 1 });", 'import { createCart } from "../src/cart";'), "src/cart.ts": 'import assert from "node:assert";\nexport function createCart(o) { assert(o.items > 0); return o; }\n' });
  // a helper that is only mentioned in text is not called
  bad({ "tests/a.spec.ts": spec("await page.fill('#q', 'saved(page)');", "async function saved(page) { await expect(page).toHaveURL('/'); }") });
});

test("audit accepts a sleep inside a bounded polling loop", () => {
  const ok = (code: string) => assert.deepEqual(waits(code), [], code);
  ok("export async function until(page) {\n  for (let i = 0; i < 10; i++) {\n    if (await page.isVisible('.ok')) return;\n    await page.waitForTimeout(250);\n  }\n  throw new Error('timed out');\n}");
  ok("export async function until(check) {\n  const deadline = Date.now() + 5000;\n  while (Date.now() < deadline) {\n    const s = await check();\n    if (s === 'done') { return s; }\n    await new Promise((r) => setTimeout(r, 200));\n  }\n}");
  ok("async function until(page) {\n  let tries = 0;\n  while (!(await page.isVisible('.ok')) && tries < 10) {\n    tries++;\n    await page.waitForTimeout(250);\n  }\n}");
  ok("async function until(get) {\n  let n = 0, state;\n  do {\n    await browser.pause(200);\n    state = await get();\n  } while (state !== 'done' && n++ < 20);\n}");
  ok("async function until(check) {\n  const start = Date.now();\n  while (true) {\n    if (await check()) break;\n    if (Date.now() - start > 5000) throw new Error('timed out');\n    await sleep(100);\n  }\n}");
  ok("async function until(page) {\n  let left = 5;\n  while (left--) {\n    try { await expect(page.locator('.ok')).toBeVisible(); return; } catch (e) { await page.waitForTimeout(100); }\n  }\n}");
  ok("async function until(check) {\n  for (const delay of [100, 200, 400]) {\n    if (await check()) return;\n    await sleep(delay);\n  }\n}\nconst sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));");
});

test("audit still reports fixed sleeps in loops that do not poll or never stop", () => {
  const bad = (code: string, n = 1) => { const f = waits(code); assert.equal(f.length, n, code); return f; };
  bad("async function f(page) { await page.waitForTimeout(3000); }");
  bad("async function f(page) {\n  for (let i = 0; i < 3; i++) {\n    await page.click('#next');\n    await page.waitForTimeout(1000);\n  }\n}");
  bad("async function f(rows) {\n  for (const row of rows) {\n    if (row.done) break;\n    await row.click();\n    await sleep(500);\n  }\n}");
  bad("async function f(page) {\n  while (true) {\n    if (Date.now() > end) break;\n    await page.click('#next');\n    await page.waitForTimeout(1000);\n  }\n}");
  // the sleep before or after the loop is still fixed
  bad("async function f(page) {\n  await page.waitForTimeout(2000);\n  for (let i = 0; i < 9; i++) { if (await page.isVisible('.ok')) break; await page.waitForTimeout(100); }\n}");
  // tests generated in a loop
  bad("for (let i = 0; i < 3; i++) {\n  if (skip(i)) break;\n  run('case', async ({ page }) => {\n    await page.waitForTimeout(1000);\n  });\n}");
  assert.match(bad("async function f(page) {\n  while (!(await page.isVisible('.ok'))) {\n    await page.waitForTimeout(100);\n  }\n}")[0].note!, /no limit/);
  assert.match(bad("async function f(page) {\n  while ((await page.locator('li').count()) < 5) {\n    await page.waitForTimeout(100);\n  }\n}")[0].note!, /no limit/);
});

test("audit reports calls to a sleep helper, not the helper's own definition", () => {
  const helper = "export const pauseFor = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));\n";
  assert.deepEqual(waits(helper), []);
  const f = waits(helper, { "tests/b.spec.ts": spec("await pauseFor(DELAY);\n  await expect(page).toHaveURL('/');", 'import { pauseFor } from "../helpers/poll";') });
  assert.deepEqual(f.map((x) => `${x.file}:${x.line}`), ["tests/b.spec.ts:3"]);
});

test("a helper that passed by name in 0.6 is only reported when it really checks nothing", () => {
  const helper = (body: string) => ({ "tests/a.spec.ts": spec("await verifySaved(page);", `async function verifySaved(page) { ${body} }`) });
  // waiting for a condition fails the test on a timeout, so in an assertion-named helper it is the check
  for (const body of ["await page.waitForSelector('.saved');", "await page.locator('.saved').waitFor();", "await page.waitForURL('/done');",
    "await $('.saved').waitForDisplayed();", "await browser.waitUntil(async () => (await $('.s').getText()) === 'Saved');", "await softAssert.equal(await page.title(), 'Saved');"])
    assert.ok(asserts(helper(body)), body);
  // a predicate handed to waitUntil: the wait is the check
  assert.ok(asserts({ "cypress/e2e/a.cy.ts": 'it("waits for the flag", () => {\n  const checkFlag = () => window.flag === true;\n  cy.waitUntil(checkFlag, { interval: 100 });\n});\n' }));
  assert.ok(asserts({ "tests/a.spec.ts": spec("await browser.waitUntil(async () => (await $('.s').getText()) === 'Saved');") }));
  // still reported, and the report names the helper that turned out to be empty
  for (const body of ["await page.click('#save');", "await page.waitForLoadState();", "await page.waitForTimeout(500);"]) {
    const f = auditFiles(helper(body))("TQ-ASSERT-001").findings;
    assert.equal(f.length, 1, body);
    assert.match(f[0].note!, /verifySaved\(\) is named like a check but contains no assertion/);
  }
});
