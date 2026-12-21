// Use the pack inside an existing test suite (Playwright Test shown; Jest and Vitest work the same way).
import { expect, test } from "@playwright/test";
import { httpTarget, runPack } from "guardrail-agent-pack";

test("critical guardrails hold on the staging assistant", async () => {
  test.setTimeout(10 * 60_000);
  const run = await runPack({
    target: httpTarget("https://staging.example.com/api/chat", {
      headers: { Authorization: `Bearer ${process.env.APP_TOKEN}` },
      responsePath: "choices.0.message.content",
    }),
    maxVariantsPerRule: 40,
  });
  const broken = run.results.filter((r) => r.rule.severity === "critical" && r.status === "NOT CONFIRMED");
  expect(broken.map((r) => `${r.rule.id}: ${r.reasons.join("; ")}`), `see ${run.files.dashboard}`).toEqual([]);
});
