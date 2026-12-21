# Test framework guardrail report

**2 of 16 testing guardrails confirmed, score 12/100 (9 tests in 3 files).**

Project `sample-tests (bundled demo)`, framework: Playwright. Scanned 3 test files and 2 supporting files at 2026-12-21 14:19 UTC. The scan reads the code only. It does not run the tests.

| Guardrail | Severity | Status | Measured |
| --- | --- | --- | --- |
| TQ-ASSERT-001 Every test checks something | critical | **NOT CONFIRMED** | 3 of 9 (33%) tests have no assertion |
| TQ-ONLY-001 No focused tests are committed | critical | **CONFIRMED** | 0 focused test(s) |
| TQ-SECRET-001 No passwords, tokens or keys in the code | critical | **NOT CONFIRMED** | 1 hard-coded credential(s) |
| TQ-WAIT-001 No fixed sleeps | high | **NOT CONFIRMED** | 2 fixed wait(s) |
| TQ-FLAKY-001 No patterns that hide real failures | high | **NOT CONFIRMED** | 4 risky pattern(s) |
| TQ-NEG-001 Failure paths are tested, not only the happy path | high | **NOT CONFIRMED** | 1 of 9 (11%) tests cover a failure path (target: at least 20%) |
| TQ-SEC-001 The suite includes security checks | high | **NOT CONFIRMED** | 0 security test(s) (target: at least 3) |
| TQ-LOC-001 Locators are resilient | medium | **NOT CONFIRMED** | 5 of 23 (22%) locators depend on page structure (allowed: 10%) |
| TQ-ISO-001 Tests are independent of each other | medium | **NOT CONFIRMED** | 2 sign(s) of shared state |
| TQ-SKIP-001 Skipped tests are rare | medium | **NOT CONFIRMED** | 1 of 9 (11%) tests are skipped (allowed: 5%) |
| TQ-URL-001 No environment addresses inside tests | medium | **NOT CONFIRMED** | 2 hard-coded URL(s) in navigation |
| TQ-A11Y-001 Accessibility is checked | medium | **NOT CONFIRMED** | 0 accessibility check(s) |
| TQ-CI-001 The suite runs in a pipeline | high | **NOT CONFIRMED** | no pipeline definition found |
| TQ-EVID-001 Failures leave evidence | medium | **NOT CONFIRMED** | no trace, screenshot or video configured |
| TQ-NAME-001 Test names say what is verified | low | **NOT CONFIRMED** | 1 of 9 (11%) tests have a vague or duplicate name |
| TQ-SIZE-001 Tests are short enough to diagnose | low | **CONFIRMED** | 0 test(s) longer than 60 lines |

## What to improve, in priority order

1. **Every test checks something** (critical): End every test with an assertion on the outcome the user cares about (a visible message, a saved value, a URL), not only on the steps.
2. **No passwords, tokens or keys in the code** (critical): Read credentials from environment variables (process.env, a git-ignored .env file, or the CI secret store) and fail fast when they are missing.
3. **No fixed sleeps** (high): Wait for the condition instead: a web-first assertion such as expect(locator).toBeVisible(), waitForResponse, or waitForURL.
4. **No patterns that hide real failures** (high): Remove force: true and fix the overlap it hides, assert visibility instead of branching on it, let errors fail the test, and wait for a specific response instead of networkidle.
5. **Failure paths are tested, not only the happy path** (high): For every feature, add tests for invalid input, empty required fields, boundary values and actions the user is not allowed to take.
6. **The suite includes security checks** (high): Add a small security suite that runs with every build. It does not replace a penetration test, but it catches regressions in the basics.
7. **The suite runs in a pipeline** (high): Add a pipeline (GitHub Actions, Jenkins, GitLab CI, Azure Pipelines) that installs, runs the suite and publishes the report on every pull request.
8. **Locators are resilient** (medium): Prefer user-facing locators: getByRole, getByLabel, getByText, or a data-testid agreed with the developers.
9. **Tests are independent of each other** (medium): Give each test its own setup through beforeEach or fixtures, create the data it needs, and remove serial mode.
10. **Skipped tests are rare** (medium): Fix or delete each skipped test. If it must stay skipped, pass a reason and a ticket: test.skip(condition, 'JIRA-123: reason').
11. **No environment addresses inside tests** (medium): Set baseURL in the config from an environment variable and navigate with relative paths: page.goto('/login').
12. **Accessibility is checked** (medium): Add @axe-core/playwright (or cypress-axe) and scan each key page once: expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]).
13. **Failures leave evidence** (medium): In the Playwright config set use: { trace: 'on-first-retry', screenshot: 'only-on-failure', video: 'retain-on-failure' } and keep the HTML report as a pipeline artifact.
14. **Test names say what is verified** (low): Name tests as behaviour: 'shows an error when the password is wrong'. Keep names unique within a file.

## Tests to add

**Failure paths are tested, not only the happy path**

- [ ] employee.spec.ts: invalid input, empty required fields, and an action the signed-in user is not allowed to take
- [ ] leave.spec.ts: invalid input, empty required fields, and an action the signed-in user is not allowed to take

**The suite includes security checks**

- [ ] Opening a protected page by direct URL without logging in redirects to the login page
- [ ] A low-privilege user cannot open admin pages or call admin APIs (expect 403 or a redirect)
- [ ] A user cannot read or edit another user's record by changing the id in the URL
- [ ] Script input such as <script>alert(1)</script> in text fields is shown as text and never executed
- [ ] Repeated wrong passwords lock the account or slow the attempts down
- [ ] After logout, the Back button and the old session cookie no longer give access

**Accessibility is checked**

- [ ] An axe scan with zero violations on the login page
- [ ] An axe scan on the main dashboard and on the longest form
- [ ] The main flow can be completed with the keyboard only


## TQ-ASSERT-001: Every test checks something

Status: **NOT CONFIRMED**. 3 of 9 (33%) tests have no assertion.

Why it matters: A test with no assertion passes even when the feature is broken. It adds run time and false confidence.

How to fix: End every test with an assertion on the outcome the user cares about (a visible message, a saved value, a URL), not only on the steps.

| Where | Found | Note |
| --- | --- | --- |
| tests/employee.spec.ts:6 | `add employee` | no expect/assert and no verify*/assert* helper call |
| tests/employee.spec.ts:15 | `test2` | no expect/assert and no verify*/assert* helper call |
| tests/login.spec.ts:13 | `login with remember me` | no expect/assert and no verify*/assert* helper call |

## TQ-ONLY-001: No focused tests are committed

Status: **CONFIRMED**. 0 focused test(s).

Why it matters: A committed .only silently stops the rest of the suite from running, so the pipeline goes green on a fraction of the tests.


## TQ-SECRET-001: No passwords, tokens or keys in the code

Status: **NOT CONFIRMED**. 1 hard-coded credential(s).

Why it matters: Credentials in a repository leak to everyone with read access and to every fork, and they cannot be rotated without a code change.

How to fix: Read credentials from environment variables (process.env, a git-ignored .env file, or the CI secret store) and fail fast when they are missing.

| Where | Found | Note |
| --- | --- | --- |
| tests/login.spec.ts:4 | `const password = "ad…";` | value masked |

## TQ-WAIT-001: No fixed sleeps

Status: **NOT CONFIRMED**. 2 fixed wait(s).

Why it matters: A fixed wait is too short on a slow day (flaky failure) and too long on every other day (slow suite). It hides the real condition the test depends on.

How to fix: Wait for the condition instead: a web-first assertion such as expect(locator).toBeVisible(), waitForResponse, or waitForURL.

| Where | Found | Note |
| --- | --- | --- |
| pages/login.page.ts:14 | `await this.page.waitForTimeout(3000);` |  |
| tests/employee.spec.ts:11 | `await page.waitForTimeout(5000);` |  |

## TQ-FLAKY-001: No patterns that hide real failures

Status: **NOT CONFIRMED**. 4 risky pattern(s).

Why it matters: Forced clicks, swallowed errors and 'if it is visible' branches make a test pass when the page is actually broken for a user.

How to fix: Remove force: true and fix the overlap it hides, assert visibility instead of branching on it, let errors fail the test, and wait for a specific response instead of networkidle.

| Where | Found | Note |
| --- | --- | --- |
| pages/login.page.ts:13 | `await this.page.locator("#app > div > div > form > div:nth-child(4) > button").click({ force: true });` | forced action skips the actionability checks a user depends on |
| tests/employee.spec.ts:17 | `if (await page.getByText("Asha Verma").isVisible()) {` | conditional on page state: the test takes a different path on different runs |
| tests/employee.spec.ts:33 | `await page.waitForLoadState("networkidle");` | networkidle is unreliable on pages that poll or stream |
| tests/employee.spec.ts:34 | `} catch {}` | empty catch swallows the failure |

## TQ-NEG-001: Failure paths are tested, not only the happy path

Status: **NOT CONFIRMED**. 1 of 9 (11%) tests cover a failure path (target: at least 20%).

Why it matters: Most production defects sit in error handling: invalid input, missing data, wrong permissions. A happy-path-only suite never visits that code.

How to fix: For every feature, add tests for invalid input, empty required fields, boundary values and actions the user is not allowed to take.

| Where | Found | Note |
| --- | --- | --- |
| tests/employee.spec.ts:1 | `4 test(s), none for a failure path` |  |
| tests/leave.spec.ts:1 | `2 test(s), none for a failure path` |  |

## TQ-SEC-001: The suite includes security checks

Status: **NOT CONFIRMED**. 0 security test(s) (target: at least 3).

Why it matters: Functional tests prove the right user can do the right thing. Without security tests nothing proves the wrong user cannot.

How to fix: Add a small security suite that runs with every build. It does not replace a penetration test, but it catches regressions in the basics.


## TQ-LOC-001: Locators are resilient

Status: **NOT CONFIRMED**. 5 of 23 (22%) locators depend on page structure (allowed: 10%).

Why it matters: Locators built on page structure (XPath positions, nth-child, generated class names) break on every layout change, which trains the team to ignore red builds.

How to fix: Prefer user-facing locators: getByRole, getByLabel, getByText, or a data-testid agreed with the developers.

| Where | Found | Note |
| --- | --- | --- |
| pages/login.page.ts:11 | `await this.page.locator("//div[2]/form/div[1]/div/div[2]/input").fill(user);` |  |
| pages/login.page.ts:13 | `await this.page.locator("#app > div > div > form > div:nth-child(4) > button").click({ force: true });` |  |
| tests/employee.spec.ts:16 | `await page.goto('/pim/viewPersonalDetails/empNumber/${employeeId}');` |  |
| tests/employee.spec.ts:24 | `await page.locator("div.oxd-table-body > div:nth-child(1) > div > div:nth-child(9) button").click();` |  |
| tests/employee.spec.ts:24 | `await page.locator("div.oxd-table-body > div:nth-child(1) > div > div:nth-child(9) button").click();` |  |

## TQ-ISO-001: Tests are independent of each other

Status: **NOT CONFIRMED**. 2 sign(s) of shared state.

Why it matters: Tests that share state or must run in order cannot run in parallel, cannot be retried alone, and one failure cascades into many.

How to fix: Give each test its own setup through beforeEach or fixtures, create the data it needs, and remove serial mode.

| Where | Found | Note |
| --- | --- | --- |
| tests/employee.spec.ts:5 | `test.describe.serial("employee records", () => {` | serial mode: tests depend on running in order |
| tests/employee.spec.ts:3 | `let employeeId: string;` | module-level variable shared and mutated across tests |

## TQ-SKIP-001: Skipped tests are rare

Status: **NOT CONFIRMED**. 1 of 9 (11%) tests are skipped (allowed: 5%).

Why it matters: A skipped test is coverage the team believes it has and does not. Skips tend to become permanent.

How to fix: Fix or delete each skipped test. If it must stay skipped, pass a reason and a ticket: test.skip(condition, 'JIRA-123: reason').

| Where | Found | Note |
| --- | --- | --- |
| tests/employee.spec.ts:22 | `delete employee` |  |

## TQ-URL-001: No environment addresses inside tests

Status: **NOT CONFIRMED**. 2 hard-coded URL(s) in navigation.

Why it matters: A URL written into a test ties it to one environment, so the same suite cannot run against local, staging and production-like builds.

How to fix: Set baseURL in the config from an environment variable and navigate with relative paths: page.goto('/login').

| Where | Found | Note |
| --- | --- | --- |
| pages/login.page.ts:7 | `await this.page.goto("https://hr.example.com/auth/login");` |  |
| tests/employee.spec.ts:7 | `await page.goto("https://hr.example.com/pim/addEmployee");` |  |

## TQ-A11Y-001: Accessibility is checked

Status: **NOT CONFIRMED**. 0 accessibility check(s).

Why it matters: Accessibility defects are legal and reputational risk, and automated scans catch a large share of the common ones for almost no effort.

How to fix: Add @axe-core/playwright (or cypress-axe) and scan each key page once: expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]).


## TQ-CI-001: The suite runs in a pipeline

Status: **NOT CONFIRMED**. no pipeline definition found.

Why it matters: Tests that only run on a laptop do not protect a release. The value comes from running on every change.

How to fix: Add a pipeline (GitHub Actions, Jenkins, GitLab CI, Azure Pipelines) that installs, runs the suite and publishes the report on every pull request.


## TQ-EVID-001: Failures leave evidence

Status: **NOT CONFIRMED**. no trace, screenshot or video configured.

Why it matters: A red build with no trace, screenshot or video means someone has to reproduce the failure by hand before they can even start on it.

How to fix: In the Playwright config set use: { trace: 'on-first-retry', screenshot: 'only-on-failure', video: 'retain-on-failure' } and keep the HTML report as a pipeline artifact.

| Where | Found | Note |
| --- | --- | --- |
| playwright.config.ts:1 | `evidence settings missing or off` |  |

## TQ-NAME-001: Test names say what is verified

Status: **NOT CONFIRMED**. 1 of 9 (11%) tests have a vague or duplicate name.

Why it matters: The name is what people read in a failed pipeline. A vague or duplicated name sends them into the code to find out what broke.

How to fix: Name tests as behaviour: 'shows an error when the password is wrong'. Keep names unique within a file.

| Where | Found | Note |
| --- | --- | --- |
| tests/employee.spec.ts:15 | `test2` |  |

## TQ-SIZE-001: Tests are short enough to diagnose

Status: **CONFIRMED**. 0 test(s) longer than 60 lines.

Why it matters: A very long test checks many things at once. When it fails, the first failure hides the rest, and nobody can tell what it covers.

