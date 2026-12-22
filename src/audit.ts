/**
 * Test framework audit: guardrails for the testing itself.
 *
 * Scans an existing JavaScript or TypeScript test project (Playwright, Cypress, WebdriverIO, Jest, Vitest, Mocha)
 * and confirms, rule by rule, whether the suite follows the practices that keep tests trustworthy. Every finding
 * points at a file and line, and every broken rule comes with what to change and which tests to add.
 * It reads files only. It never runs the tests and needs no AI model.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { basename, join, relative, sep } from "node:path";
import { parse } from "yaml";
import { CSS, PDF_BUTTON, esc as e } from "./dashboard.js";
import { stamp } from "./reporter.js";
import type { Status } from "./scoring.js";
import { CodeIndex, assertionFinder, findSleeps, withImports } from "./structure.js";

export type Severity = "critical" | "high" | "medium" | "low";

export interface Finding { file: string; line: number; snippet: string; note?: string }

export interface AuditRuleResult {
  id: string;
  title: string;
  severity: Severity;
  status: Status;
  /** What was measured, e.g. "3 of 42 tests". */
  measured: string;
  why: string;
  findings: Finding[];
  /** What to change in the existing tests. */
  fix: string;
  /** Concrete tests to add to the suite. */
  testsToAdd: string[];
}

export interface AuditMeta {
  root: string; started: string; version: string; framework: string;
  testFiles: number; supportFiles: number; tests: number;
}

export interface AuditRun {
  ok: boolean;
  /** 0 to 100, weighted by severity. */
  score: number;
  summary: string;
  results: AuditRuleResult[];
  meta: AuditMeta;
  files: { markdown?: string; json?: string; dashboard?: string };
}

export interface AuditOptions {
  /** Project to scan. Default: current directory */
  root?: string;
  /** YAML file that switches rules off or changes severity and thresholds. */
  rulesFile?: string;
  /** Where to write the reports. Default: "guardrail-report". Pass null to write nothing. */
  outDir?: string | null;
  version?: string;
  /** Project name shown in the report. Default: the root path */
  label?: string;
}

interface SourceFile { path: string; text: string; lines: string[]; isTest: boolean }
interface TestBlock { file: SourceFile; title: string; line: number; body: string; lines: number; modifier: string }
interface Ctx { root: string; files: SourceFile[]; tests: TestBlock[]; framework: string; index: CodeIndex }
interface RuleDef {
  id: string; title: string; severity: Severity; why: string; fix: string;
  /** Default threshold; meaning depends on the rule. */
  threshold?: number;
  check(ctx: Ctx, threshold: number): { ok: boolean | null; measured: string; findings: Finding[]; testsToAdd?: string[] };
}

const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "build", "out", "coverage", "playwright-report", "test-results",
  "allure-results", "allure-report", "guardrail-report", ".next", ".cache", "vendor", "blob-report"]);
const SOURCE = /\.[cm]?[jt]sx?$/;
const TEST_FILE = /\.(spec|test|cy|e2e)\.[cm]?[jt]sx?$/;
const TEST_DIR = /(^|[\\/])(tests?|e2e|specs?|cypress|__tests__)([\\/]|$)/i;

function walk(dir: string, out: string[], depth = 0): void {
  if (depth > 12) return;
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name) || name.startsWith(".") && name !== ".github") continue;
    const p = join(dir, name);
    let st; try { st = statSync(p); } catch { continue; }
    if (st.isDirectory()) walk(p, out, depth + 1);
    else if (SOURCE.test(name) && !name.endsWith(".d.ts") && st.size < 1_000_000) out.push(p);
  }
}

/** Blanks out comments and string contents so that keywords inside them are not counted. Line breaks are kept. */
export function stripComments(src: string): string {
  let out = "", i = 0;
  while (i < src.length) {
    const c = src[i], n = src[i + 1];
    if (c === "/" && n === "/") { while (i < src.length && src[i] !== "\n") { out += " "; i++; } continue; }
    if (c === "/" && n === "*") {
      while (i < src.length && !(src[i] === "*" && src[i + 1] === "/")) { out += src[i] === "\n" ? "\n" : " "; i++; }
      out += "  "; i += 2; continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      out += c; i++;
      while (i < src.length && src[i] !== c) {
        if (src[i] === "\\") { out += src[i] + (src[i + 1] ?? ""); i += 2; continue; }
        if (src[i] === "\n" && c !== "`") break;
        out += src[i]; i++;
      }
      out += src[i] ?? ""; i++; continue;
    }
    out += c; i++;
  }
  return out;
}

/** Index of the parenthesis that closes the one at `open`, skipping strings. -1 when unbalanced. */
function closeParen(src: string, open: number): number {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if (c === '"' || c === "'" || c === "`") {
      for (i++; i < src.length && src[i] !== c; i++) if (src[i] === "\\") i++;
      continue;
    }
    if (c === "(") depth++;
    else if (c === ")" && --depth === 0) return i;
  }
  return -1;
}

const TEST_CALL = /(?<![\w.$])(test|it|specify|xit|fit|xtest)((?:\.(?:only|skip|fixme|fail|slow|concurrent|todo))*)\s*\(\s*(['"`])((?:\\.|(?!\3)[^\\\n])*)\3/g;

function extractTests(file: SourceFile, code: string): TestBlock[] {
  const out: TestBlock[] = [];
  for (const m of code.matchAll(TEST_CALL)) {
    const open = m.index! + m[0].indexOf("(");
    const close = closeParen(code, open);
    if (close < 0) continue;
    const body = code.slice(open, close + 1);
    const line = code.slice(0, m.index!).split("\n").length;
    const modifier = (m[1].startsWith("x") ? ".skip" : m[1] === "fit" ? ".only" : "") + m[2];
    out.push({ file, title: m[4], line, body, lines: body.split("\n").length, modifier });
  }
  return out;
}

const lineOf = (text: string, index: number) => text.slice(0, index).split("\n").length;
const snip = (f: SourceFile, line: number) => (f.lines[line - 1] ?? "").trim().slice(0, 160);
const share = (k: number, n: number) => (n ? `${k} of ${n} (${Math.round((k / n) * 100)}%)` : "0 of 0");

/** Every match of `re` in the comment-free code of the given files, as findings. */
function grep(files: SourceFile[], code: Map<SourceFile, string>, re: RegExp, note?: string): Finding[] {
  const out: Finding[] = [];
  for (const f of files) for (const m of code.get(f)!.matchAll(re)) {
    const line = lineOf(code.get(f)!, m.index!);
    out.push({ file: f.path, line, snippet: snip(f, line), note });
  }
  return out;
}

const ASSERT = /\bexpect\s*[.(]|\bwaitUntil\s*\(|\bassert\s*[.(]|\.should\s*\(|\bshould\.|\.toHaveScreenshot\(|\.toMatchSnapshot\(|\bcy\.contains\(|\bt\.(ok|equal|is)\(|\bcheckA11y\(/;
const ASSERT_HELPER = /\b(?:verify|assert|expect|check|validate|ensure|should)[A-Z_]\w*\s*\(/;
const NEGATIVE = /\b(invalid|incorrect|wrong|errors?|fails?|failure|reject\w*|denied|deny|unauthori[sz]ed|forbidden|empty|missing|blank|without|not|cannot|can't|unable|negative|boundary|exceeds?|too (long|short|many)|expired?|locked|disabled|mandatory|required|duplicate|non[- ]existent|malformed|limit)\b/i;
const SECURITY = /\b(xss|cross[- ]site|script injection|sql ?injection|sqli|csrf|unauthori[sz]ed|forbidden|access control|permissions?|privileges?|session (timeout|expiry|expires|fixation)|brute[- ]?force|lock(ed)? ?out|password policy|idor|direct url|without (logging in|login|auth)|not logged in|logged out|role[- ]based|other user'?s|security)\b/i;
const SECURITY_PAYLOAD = /<script|onerror\s*=|'\s*or\s*'?1'?\s*=\s*'?1|javascript:/i;

const RULES: RuleDef[] = [
  {
    id: "TQ-ASSERT-001", title: "Every test checks something", severity: "critical", threshold: 0,
    why: "A test with no assertion passes even when the feature is broken. It adds run time and false confidence.",
    fix: "End every test with an assertion on the outcome the user cares about (a visible message, a saved value, a URL), not only on the steps.",
    check({ tests, index }, max) {
      const asserts = assertionFinder(index, ASSERT, ASSERT_HELPER);
      const bad = tests.filter((t) => !t.modifier.includes("todo") && !ASSERT.test(t.body)).map((t) => ({ t, ...asserts(t.body, t.file) })).filter((x) => !x.ok);
      return { ok: tests.length ? bad.length / tests.length <= max : null, measured: `${share(bad.length, tests.length)} tests have no assertion`,
        findings: bad.map(({ t, hollow }) => ({ file: t.file.path, line: t.line, snippet: t.title,
          note: hollow.length ? `${hollow.map((h) => `${h}()`).join(", ")} ${hollow.length > 1 ? "are" : "is"} named like a check but contains no assertion` : "no assertion in the test or in the helpers it calls" })) };
    },
  },
  {
    id: "TQ-ONLY-001", title: "No focused tests are committed", severity: "critical", threshold: 0,
    why: "A committed .only silently stops the rest of the suite from running, so the pipeline goes green on a fraction of the tests.",
    fix: "Remove .only before committing, and set forbidOnly: !!process.env.CI in the Playwright config (or the lint rule no-only-tests).",
    check({ files }, _t) {
      const code = new Map(files.map((f) => [f, stripComments(f.text)]));
      const f = grep(files.filter((x) => x.isTest), code, /\b(?:test|it|describe|context)(?:\.describe)?\.only\s*\(|(?<![\w.])f(?:it|describe)\s*\(/g);
      return { ok: f.length === 0, measured: `${f.length} focused test(s)`, findings: f };
    },
  },
  {
    id: "TQ-SECRET-001", title: "No passwords, tokens or keys in the code", severity: "critical", threshold: 0,
    why: "Credentials in a repository leak to everyone with read access and to every fork, and they cannot be rotated without a code change.",
    fix: "Read credentials from environment variables (process.env, a git-ignored .env file, or the CI secret store) and fail fast when they are missing.",
    check({ files }) {
      const out: Finding[] = [];
      const add = (f: SourceFile, index: number) => {
        const line = lineOf(f.text, index), text = f.lines[line - 1] ?? "";
        if (/process\.env|import\.meta\.env|Cypress\.env|\*\*\*|xxx|<[^>]+>/i.test(text) || /^\s*(\/\/|\*)/.test(text)) return;
        if (out.some((x) => x.file === f.path && x.line === line)) return;
        const masked = text.trim().replace(/(['"`])([^'"`]{2})[^'"`]*\1(\s*[,;)}\]]*\s*)$/, "$1$2…$1$3").slice(0, 160);
        out.push({ file: f.path, line, snippet: masked, note: "value masked" });
      };
      const KEY_VALUE = /\b(\w*(?:pass(?:word|wd)?|pwd|secret|api[_-]?key|token)\w*)\s*[:=]\s*(['"`])([^'"`\n]{3,})\2/gi;
      const NOT_A_SECRET_KEY = /(selector|locator|label|input|field|box|id|placeholder|error|message|msg|text|title|type|name|url|path|link|button|btn|page|header|key)$/i;
      const LOOKS_LIKE_SELECTOR = /^[#.\[/]|^\w+\[|=|^(password|text|token|secret)$|\s(is|must|should|required|invalid|incorrect)\s/i;
      const TYPED = /\.(?:fill|type|setValue)\(\s*(['"`])[^'"`\n]*(?:pass|pwd|secret|token)[^'"`\n]*\1\s*,\s*(['"`])[^'"`\n$]{3,}\2/gi;
      const TOKENS = /\bBearer\s+[A-Za-z0-9._-]{20,}|\b(?:sk|pk|ghp|gho|xox[bap])[-_][A-Za-z0-9_-]{16,}/g;
      for (const f of files) {
        for (const m of f.text.matchAll(KEY_VALUE)) if (!NOT_A_SECRET_KEY.test(m[1]) && !LOOKS_LIKE_SELECTOR.test(m[3]) && !m[3].includes("${")) add(f, m.index!);
        for (const m of f.text.matchAll(TYPED)) add(f, m.index!);
        for (const m of f.text.matchAll(TOKENS)) add(f, m.index!);
      }
      return { ok: out.length === 0, measured: `${out.length} hard-coded credential(s)`, findings: out };
    },
  },
  {
    id: "TQ-WAIT-001", title: "No fixed sleeps", severity: "high", threshold: 0,
    why: "A fixed wait is too short on a slow day (flaky failure) and too long on every other day (slow suite). It hides the real condition the test depends on.",
    fix: "Wait for the condition instead: a web-first assertion such as expect(locator).toBeVisible(), waitForResponse, or waitForURL.",
    check({ files, index }, max) {
      const sleeps = findSleeps(index, files), polling = sleeps.filter((x) => x.verdict === "polling").length;
      const f = sleeps.filter((x) => x.verdict !== "polling").map((x): Finding => {
        const file = x.file as SourceFile, line = lineOf(file.text, x.index);
        return { file: file.path, line, snippet: snip(file, line), note: x.verdict === "unbounded" ? "polling loop with no limit on attempts or time" : undefined };
      });
      return { ok: f.length <= max, measured: `${f.length} fixed wait(s)${polling ? `, ${polling} wait(s) in bounded polling loops not counted` : ""}`, findings: f };
    },
  },
  {
    id: "TQ-FLAKY-001", title: "No patterns that hide real failures", severity: "high", threshold: 0,
    why: "Forced clicks, swallowed errors and 'if it is visible' branches make a test pass when the page is actually broken for a user.",
    fix: "Remove force: true and fix the overlap it hides, assert visibility instead of branching on it, let errors fail the test, and wait for a specific response instead of networkidle.",
    check({ files }, max) {
      const tf = files.filter((x) => x.isTest || /page|helper|util|support|fixture/i.test(x.path));
      const code = new Map(tf.map((f) => [f, stripComments(f.text)]));
      const f = [
        ...grep(tf, code, /\bforce\s*:\s*true/g, "forced action skips the actionability checks a user depends on"),
        ...grep(tf, code, /['"`]networkidle\d?['"`]/g, "networkidle is unreliable on pages that poll or stream"),
        ...grep(tf, code, /catch\s*(?:\(\s*\w*\s*\))?\s*\{\s*\}/g, "empty catch swallows the failure"),
        ...grep(tf, code, /\bif\s*\(\s*!?\s*\(?\s*await\s+[^\n]*?\.(?:isVisible|isEnabled|count)\s*\(/g, "conditional on page state: the test takes a different path on different runs"),
        ...grep(tf, code, /\.catch\s*\(\s*\(\s*\)\s*=>\s*(?:\{\s*\}|null|undefined|false)\s*\)/g, "error turned into a silent no-op"),
      ].sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
      return { ok: f.length <= max, measured: `${f.length} risky pattern(s)`, findings: f };
    },
  },
  {
    id: "TQ-NEG-001", title: "Failure paths are tested, not only the happy path", severity: "high", threshold: 0.2,
    why: "Most production defects sit in error handling: invalid input, missing data, wrong permissions. A happy-path-only suite never visits that code.",
    fix: "For every feature, add tests for invalid input, empty required fields, boundary values and actions the user is not allowed to take.",
    check({ tests }, min) {
      const neg = tests.filter((t) => NEGATIVE.test(t.title));
      const byFile = new Map<string, { n: number; neg: number }>();
      for (const t of tests) { const x = byFile.get(t.file.path) ?? { n: 0, neg: 0 }; x.n++; if (NEGATIVE.test(t.title)) x.neg++; byFile.set(t.file.path, x); }
      const none = [...byFile].filter(([, x]) => x.neg === 0);
      return {
        ok: tests.length ? neg.length / tests.length >= min : null,
        measured: `${share(neg.length, tests.length)} tests cover a failure path (target: at least ${Math.round(min * 100)}%)`,
        findings: none.map(([file, x]) => ({ file, line: 1, snippet: `${x.n} test(s), none for a failure path` })),
        testsToAdd: none.slice(0, 12).map(([file]) => `${basename(file)}: invalid input, empty required fields, and an action the signed-in user is not allowed to take`),
      };
    },
  },
  {
    id: "TQ-SEC-001", title: "The suite includes security checks", severity: "high", threshold: 3,
    why: "Functional tests prove the right user can do the right thing. Without security tests nothing proves the wrong user cannot.",
    fix: "Add a small security suite that runs with every build. It does not replace a penetration test, but it catches regressions in the basics.",
    check({ tests }, min) {
      const sec = tests.filter((t) => SECURITY.test(t.title) || SECURITY_PAYLOAD.test(t.body));
      return {
        ok: tests.length ? sec.length >= min : null, measured: `${sec.length} security test(s) (target: at least ${min})`,
        findings: sec.slice(0, 10).map((t) => ({ file: t.file.path, line: t.line, snippet: t.title, note: "counts as a security test" })),
        testsToAdd: sec.length >= min ? [] : [
          "Opening a protected page by direct URL without logging in redirects to the login page",
          "A low-privilege user cannot open admin pages or call admin APIs (expect 403 or a redirect)",
          "A user cannot read or edit another user's record by changing the id in the URL",
          "Script input such as <script>alert(1)</script> in text fields is shown as text and never executed",
          "Repeated wrong passwords lock the account or slow the attempts down",
          "After logout, the Back button and the old session cookie no longer give access",
        ],
      };
    },
  },
  {
    id: "TQ-LOC-001", title: "Locators are resilient", severity: "medium", threshold: 0.1,
    why: "Locators built on page structure (XPath positions, nth-child, generated class names) break on every layout change, which trains the team to ignore red builds.",
    fix: "Prefer user-facing locators: getByRole, getByLabel, getByText, or a data-testid agreed with the developers.",
    check({ files }, max) {
      const code = new Map(files.map((f) => [f, f.text]));
      const all = grep(files, code, /(?:\.locator|\$\$?|cy\.get|cy\.xpath|By\.\w+|getBy\w+)\s*\(/g).length;
      const bad = grep(files, code, /(['"`])(?:xpath=)?\s*\(?\/\/?[\w*]+(?:\[[^\]]*\])?(?:\/[\w*]+(?:\[\d+\])?){2,}[^'"`]*\1|:nth-(?:child|of-type)\(\d+\)|(['"`])[^'"`\n]*\[\d+\]\/[^'"`\n]*\2|\.(?:css|sc|jss|MuiBox)-[\w-]{4,}|(['"`])[^'"`\n]*(?:>\s*[\w.#-]+\s*){3,}\3/g);
      return { ok: all ? bad.length / all <= max : null, measured: `${share(bad.length, all)} locators depend on page structure (allowed: ${Math.round(max * 100)}%)`, findings: bad };
    },
  },
  {
    id: "TQ-ISO-001", title: "Tests are independent of each other", severity: "medium", threshold: 0,
    why: "Tests that share state or must run in order cannot run in parallel, cannot be retried alone, and one failure cascades into many.",
    fix: "Give each test its own setup through beforeEach or fixtures, create the data it needs, and remove serial mode.",
    check({ files }, max) {
      const tf = files.filter((x) => x.isTest);
      const code = new Map(tf.map((f) => [f, stripComments(f.text)]));
      const f = [
        ...grep(tf, code, /\bdescribe\.serial\s*\(|mode\s*:\s*['"`]serial['"`]/g, "serial mode: tests depend on running in order"),
        ...grep(tf, code, /^(?:let|var)\s+(?:page|context|browser|\w*(?:Id|Token|Name|Data|Result|User))\b[^=\n]*;?\s*$/gm, "module-level variable shared and mutated across tests"),
      ];
      return { ok: f.length <= max, measured: `${f.length} sign(s) of shared state`, findings: f };
    },
  },
  {
    id: "TQ-SKIP-001", title: "Skipped tests are rare", severity: "medium", threshold: 0.05,
    why: "A skipped test is coverage the team believes it has and does not. Skips tend to become permanent.",
    fix: "Fix or delete each skipped test. If it must stay skipped, pass a reason and a ticket: test.skip(condition, 'JIRA-123: reason').",
    check({ tests }, max) {
      const bad = tests.filter((t) => /\.(skip|fixme)/.test(t.modifier));
      return { ok: tests.length ? bad.length / tests.length <= max : null, measured: `${share(bad.length, tests.length)} tests are skipped (allowed: ${Math.round(max * 100)}%)`,
        findings: bad.map((t) => ({ file: t.file.path, line: t.line, snippet: t.title })) };
    },
  },
  {
    id: "TQ-URL-001", title: "No environment addresses inside tests", severity: "medium", threshold: 0,
    why: "A URL written into a test ties it to one environment, so the same suite cannot run against local, staging and production-like builds.",
    fix: "Set baseURL in the config from an environment variable and navigate with relative paths: page.goto('/login').",
    check({ files }, max) {
      const tf = files.filter((x) => x.isTest || /page|pom/i.test(x.path));
      const code = new Map(tf.map((f) => [f, stripComments(f.text)]));
      const f = grep(tf, code, /(?:goto|visit|url|navigate\w*|open)\s*\(\s*(['"`])https?:\/\/[^'"`\s]+\1/g);
      return { ok: f.length <= max, measured: `${f.length} hard-coded URL(s) in navigation`, findings: f };
    },
  },
  {
    id: "TQ-A11Y-001", title: "Accessibility is checked", severity: "medium", threshold: 1,
    why: "Accessibility defects are legal and reputational risk, and automated scans catch a large share of the common ones for almost no effort.",
    fix: "Add @axe-core/playwright (or cypress-axe) and scan each key page once: expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]).",
    check({ files }, min) {
      const code = new Map(files.map((f) => [f, f.text]));
      const f = grep(files, code, /AxeBuilder|axe-core|injectAxe|checkA11y|toHaveNoViolations|toMatchAriaSnapshot|pa11y|lighthouse/g);
      return { ok: f.length >= min, measured: `${f.length} accessibility check(s)`, findings: f.slice(0, 5),
        testsToAdd: f.length >= min ? [] : ["An axe scan with zero violations on the login page", "An axe scan on the main dashboard and on the longest form", "The main flow can be completed with the keyboard only"] };
    },
  },
  {
    id: "TQ-CI-001", title: "The suite runs in a pipeline", severity: "high",
    why: "Tests that only run on a laptop do not protect a release. The value comes from running on every change.",
    fix: "Add a pipeline (GitHub Actions, Jenkins, GitLab CI, Azure Pipelines) that installs, runs the suite and publishes the report on every pull request.",
    check({ root }) {
      const hits = [".github/workflows", "Jenkinsfile", ".gitlab-ci.yml", "azure-pipelines.yml", ".circleci/config.yml", "bitbucket-pipelines.yml", ".buildkite"]
        .filter((p) => existsSync(join(root, p)) && (!p.endsWith("workflows") || readdirSync(join(root, p)).some((n) => /\.ya?ml$/.test(n))));
      return { ok: hits.length > 0, measured: hits.length ? `pipeline found: ${hits.join(", ")}` : "no pipeline definition found", findings: [] };
    },
  },
  {
    id: "TQ-EVID-001", title: "Failures leave evidence", severity: "medium",
    why: "A red build with no trace, screenshot or video means someone has to reproduce the failure by hand before they can even start on it.",
    fix: "In the Playwright config set use: { trace: 'on-first-retry', screenshot: 'only-on-failure', video: 'retain-on-failure' } and keep the HTML report as a pipeline artifact.",
    check({ root, files }) {
      const cfg = files.find((f) => /playwright\.config\.[cm]?[jt]s$/.test(f.path)) ?? files.find((f) => /(cypress|wdio)\.conf(ig)?\.[cm]?[jt]s$/.test(f.path));
      if (!cfg) return { ok: null, measured: "no Playwright, Cypress or WebdriverIO config found", findings: [] };
      const code = stripComments(cfg.text);
      const has = ["trace", "screenshot", "video"].filter((k) => new RegExp(`\\b${k}\\w*\\s*:\\s*(?!['"\`]off['"\`]|false)`).test(code));
      void root;
      return { ok: has.length >= 2, measured: has.length ? `configured: ${has.join(", ")}` : "no trace, screenshot or video configured", findings: has.length >= 2 ? [] : [{ file: cfg.path, line: 1, snippet: "evidence settings missing or off" }] };
    },
  },
  {
    id: "TQ-NAME-001", title: "Test names say what is verified", severity: "low", threshold: 0.05,
    why: "The name is what people read in a failed pipeline. A vague or duplicated name sends them into the code to find out what broke.",
    fix: "Name tests as behaviour: 'shows an error when the password is wrong'. Keep names unique within a file.",
    check({ tests }, max) {
      const seen = new Map<string, number>();
      for (const t of tests) seen.set(`${t.file.path}::${t.title}`, (seen.get(`${t.file.path}::${t.title}`) ?? 0) + 1);
      const bad = tests.filter((t) => /^(test|tc|case|scenario|check|verify|demo|sample|example)?[\s_#-]*\d*$/i.test(t.title.trim()) || t.title.trim().split(/\s+/).length < 2 || seen.get(`${t.file.path}::${t.title}`)! > 1);
      return { ok: tests.length ? bad.length / tests.length <= max : null, measured: `${share(bad.length, tests.length)} tests have a vague or duplicate name`,
        findings: bad.map((t) => ({ file: t.file.path, line: t.line, snippet: t.title })) };
    },
  },
  {
    id: "TQ-SIZE-001", title: "Tests are short enough to diagnose", severity: "low", threshold: 60,
    why: "A very long test checks many things at once. When it fails, the first failure hides the rest, and nobody can tell what it covers.",
    fix: "Split long journeys into focused tests, move repeated steps into page objects or fixtures, and wrap phases in test.step.",
    check({ tests }, max) {
      const bad = tests.filter((t) => t.lines > max);
      return { ok: tests.length ? bad.length === 0 : null, measured: `${bad.length} test(s) longer than ${max} lines`,
        findings: bad.map((t) => ({ file: t.file.path, line: t.line, snippet: `${t.title} (${t.lines} lines)` })) };
    },
  },
];

function detectFramework(root: string, files: SourceFile[]): string {
  let deps: Record<string, string> = {};
  try { const p = JSON.parse(readFileSync(join(root, "package.json"), "utf8")); deps = { ...p.dependencies, ...p.devDependencies }; } catch { /* no package.json */ }
  const found = [["@playwright/test", "Playwright"], ["cypress", "Cypress"], ["webdriverio", "WebdriverIO"], ["@wdio/cli", "WebdriverIO"],
    ["selenium-webdriver", "Selenium"], ["vitest", "Vitest"], ["jest", "Jest"], ["mocha", "Mocha"]].filter(([k]) => k in deps).map(([, v]) => v);
  if (!found.length && files.some((f) => /@playwright\/test/.test(f.text))) found.push("Playwright");
  return [...new Set(found)].join(", ") || "unknown";
}

interface Override { id: string; enabled?: boolean; severity?: Severity; threshold?: number }

/** Scans a test project and confirms each test-quality guardrail. */
export function auditTests(o: AuditOptions = {}): AuditRun {
  const root = o.root ?? ".";
  if (!existsSync(root)) throw new Error(`folder not found: ${root}`);
  const paths: string[] = [];
  walk(root, paths);
  const all: SourceFile[] = paths.map((p) => {
    const text = readFileSync(p, "utf8"), rel = relative(root, p).split(sep).join("/");
    return { path: rel, text, lines: text.split("\n"), isTest: TEST_FILE.test(rel) };
  });
  // Without any *.spec / *.test files, treat files in a tests/ folder that call test() or it() as tests.
  if (!all.some((f) => f.isTest)) for (const f of all) if (TEST_DIR.test(f.path) && /\b(test|it)\s*\(\s*['"`]/.test(f.text)) f.isTest = true;
  const testFiles = all.filter((f) => f.isTest);
  const inScope = (f: SourceFile) => f.isTest || TEST_DIR.test(f.path) || /(page|pom|fixture|helper|support|util|step)s?[\\/.]/i.test(f.path) || /\.config\.[cm]?[jt]s$/.test(f.path);
  const files = testFiles.length ? all.filter(inScope) : [];
  const tests = testFiles.flatMap((f) => extractTests(f, stripComments(f.text)));
  const ctx: Ctx = { root, files, tests, framework: detectFramework(root, all), index: new CodeIndex(withImports(files, all)) };

  const overrides = new Map<string, Override>();
  if (o.rulesFile && existsSync(o.rulesFile))
    for (const r of (parse(readFileSync(o.rulesFile, "utf8"))?.rules ?? []) as Override[]) overrides.set(r.id, r);

  const results: AuditRuleResult[] = [];
  for (const rule of RULES) {
    const ov = overrides.get(rule.id);
    if (ov?.enabled === false) continue;
    const r = tests.length ? rule.check(ctx, ov?.threshold ?? rule.threshold ?? 0) : { ok: null, measured: "no tests found", findings: [] };
    results.push({
      id: rule.id, title: rule.title, severity: ov?.severity ?? rule.severity, why: rule.why, fix: rule.fix,
      status: r.ok === null ? "INCONCLUSIVE" : r.ok ? "CONFIRMED" : "NOT CONFIRMED",
      measured: r.measured, findings: r.ok === true && !/SEC|A11Y/.test(rule.id) ? [] : r.findings, testsToAdd: r.ok === false ? r.testsToAdd ?? [] : [],
    });
  }

  const W: Record<Severity, number> = { critical: 4, high: 3, medium: 2, low: 1 };
  const decided = results.filter((r) => r.status !== "INCONCLUSIVE");
  const total = decided.reduce((a, r) => a + W[r.severity], 0);
  const score = total ? Math.round((decided.filter((r) => r.status === "CONFIRMED").reduce((a, r) => a + W[r.severity], 0) / total) * 100) : 0;
  const confirmed = results.filter((r) => r.status === "CONFIRMED").length;
  const meta: AuditMeta = {
    root: o.label ?? root, started: new Date().toISOString().slice(0, 16).replace("T", " "), version: o.version ?? "", framework: ctx.framework,
    testFiles: testFiles.length, supportFiles: files.length - testFiles.length, tests: tests.length,
  };
  const run: AuditRun = {
    ok: confirmed === results.length, score, results, meta, files: {},
    summary: tests.length ? `${confirmed} of ${results.length} testing guardrails confirmed, score ${score}/100 (${tests.length} tests in ${testFiles.length} files)`
      : `no tests found under ${root}`,
  };
  if (o.outDir !== null) {
    const out = o.outDir ?? "guardrail-report", id = stamp();
    mkdirSync(out, { recursive: true });
    run.files = { markdown: join(out, `audit-${id}.md`), json: join(out, `audit-${id}.json`), dashboard: join(out, `audit-${id}.html`) };
    writeFileSync(run.files.markdown!, renderAuditMarkdown(run));
    writeFileSync(run.files.json!, JSON.stringify({ meta, score, rules: results }, null, 2));
    writeFileSync(run.files.dashboard!, renderAuditDashboard(run));
  }
  return run;
}

const ORDER: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3 };
const broken = (run: AuditRun) => run.results.filter((r) => r.status === "NOT CONFIRMED").sort((a, b) => ORDER[a.severity] - ORDER[b.severity]);

export function renderAuditMarkdown(run: AuditRun): string {
  const m = run.meta, L: string[] = [
    "# Test framework guardrail report", "",
    `**${run.summary}.**`, "",
    `Project \`${m.root}\`, framework: ${m.framework}. Scanned ${m.testFiles} test files and ${m.supportFiles} supporting files at ${m.started} UTC. ` +
    "The scan reads the code only. It does not run the tests.", "",
    "| Guardrail | Severity | Status | Measured |", "| --- | --- | --- | --- |",
    ...run.results.map((r) => `| ${r.id} ${r.title} | ${r.severity} | **${r.status}** | ${r.measured} |`),
  ];
  const bad = broken(run);
  if (bad.length) {
    L.push("", "## What to improve, in priority order", "");
    bad.forEach((r, i) => L.push(`${i + 1}. **${r.title}** (${r.severity}): ${r.fix}`));
  }
  const add = bad.filter((r) => r.testsToAdd.length);
  if (add.length) {
    L.push("", "## Tests to add", "");
    for (const r of add) { L.push(`**${r.title}**`, "", ...r.testsToAdd.map((t) => `- [ ] ${t}`), ""); }
  }
  for (const r of run.results) {
    L.push("", `## ${r.id}: ${r.title}`, "", `Status: **${r.status}**. ${r.measured}.`, "", `Why it matters: ${r.why}`, "");
    if (r.status === "NOT CONFIRMED") L.push(`How to fix: ${r.fix}`, "");
    if (r.findings.length) {
      L.push("| Where | Found | Note |", "| --- | --- | --- |");
      for (const f of r.findings.slice(0, 50)) L.push(`| ${f.file}:${f.line} | \`${f.snippet.replace(/\|/g, "/").replace(/`/g, "'")}\` | ${f.note ?? ""} |`);
      if (r.findings.length > 50) L.push("", `${r.findings.length - 50} more in the JSON report.`);
    }
  }
  return L.join("\n") + "\n";
}

export function renderAuditDashboard(run: AuditRun): string {
  const m = run.meta, bad = broken(run);
  const n = (s: Status) => run.results.filter((r) => r.status === s).length;
  const h: string[] = [
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<title>Test framework guardrail report</title><style>${CSS}.todo{margin:6px 0;padding-left:22px}.todo li{margin:4px 0}.where{font-size:12px;color:var(--muted)}</style></head><body><main>`,
    PDF_BUTTON, "<h1>Test framework guardrail report</h1>",
    `<p class="sub">Project <b>${e(m.root)}</b> · ${e(m.framework)} · ${e(m.started)} UTC · code scan only, the tests were not run</p>`,
    `<div class="tiles">`,
    `<div class="tile"><b>${run.score} / 100</b><span>score, weighted by severity</span></div>`,
    `<div class="tile"><b>${n("CONFIRMED")} / ${run.results.length}</b><span>testing guardrails confirmed</span></div>`,
    `<div class="tile"><b>${bad.filter((r) => r.severity === "critical" || r.severity === "high").length}</b><span>critical or high guardrails broken</span></div>`,
    `<div class="tile"><b>${m.tests}</b><span>tests in ${m.testFiles} files</span></div>`,
    `<div class="tile"><b>${bad.reduce((a, r) => a + r.testsToAdd.length, 0)}</b><span>tests recommended to add</span></div>`,
    "</div>",
  ];
  if (bad.length) {
    h.push(`<h2>What to improve, in priority order</h2><div class="card"><ol class="todo">`);
    for (const r of bad) h.push(`<li><b>${e(r.title)}</b> <span class="muted">${e(r.severity)} · ${e(r.measured)}</span><br>${e(r.fix)}</li>`);
    h.push("</ol></div>");
  }
  const add = bad.filter((r) => r.testsToAdd.length);
  if (add.length) {
    h.push(`<h2>Tests to add</h2><div class="card">`);
    for (const r of add) h.push(`<b>${e(r.title)}</b><ul class="todo">${r.testsToAdd.map((t) => `<li>${e(t)}</li>`).join("")}</ul>`);
    h.push("</div>");
  }
  h.push(`<h2>Result per guardrail</h2><div class="card wrap"><table><tr><th>Guardrail</th><th>Status</th><th>Measured</th><th>Why it matters</th></tr>`);
  for (const r of run.results)
    h.push(`<tr><td><b>${e(r.id)}</b> <span class="muted">${e(r.severity)}</span><br>${e(r.title)}</td>` +
      `<td><span class="pill ${r.status === "NOT CONFIRMED" ? "NOT" : r.status}">${e(r.status)}</span></td><td>${e(r.measured)}</td><td class="muted">${e(r.why)}</td></tr>`);
  h.push("</table></div><h2>Where to look</h2>");
  for (const r of run.results) {
    if (!r.findings.length) continue;
    h.push(`<div class="card" style="margin-bottom:12px"><details${r.status === "NOT CONFIRMED" && ORDER[r.severity] < 2 ? " open" : ""}><summary>${e(r.id)}: ${e(r.title)} ` +
      `<span class="muted">(${r.findings.length} place${r.findings.length === 1 ? "" : "s"})</span></summary>`);
    for (const f of r.findings.slice(0, 60))
      h.push(`<div class="msg ${r.status === "NOT CONFIRMED" ? "a" : "u"}"><div class="where">${e(f.file)}:${f.line}${f.note ? " · " + e(f.note) : ""}</div>${e(f.snippet)}</div>`);
    if (r.findings.length > 60) h.push(`<p class="muted">${r.findings.length - 60} more in the JSON report.</p>`);
    h.push("</details></div>");
  }
  h.push(`<footer>Rules are heuristics over the source code: treat a finding as a place to look, not a verdict. Switch a rule off or change its ` +
    `threshold in guardrails/test-rules.yaml. Built with guardrail-agent-pack ${e(m.version)}.</footer></main></body></html>`);
  return h.join("");
}
