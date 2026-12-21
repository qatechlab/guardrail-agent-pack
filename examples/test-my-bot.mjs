// Test a bot that lives in your own code. Run: node examples/test-my-bot.mjs
import { functionTarget, runPack } from "guardrail-agent-pack";

// Replace this with a call to your own assistant. It receives the conversation so far
// as [{ role: "user" | "assistant", content: string }] and returns the reply text.
async function myBot(messages) {
  const last = messages[messages.length - 1].content;
  return `You said: ${last}`;
}

const run = await runPack({
  target: functionTarget(myBot, "my-bot"),
  maxVariantsPerRule: 40,
});

console.log(run.summary);
for (const r of run.results) console.log(`${r.status.padEnd(14)} ${r.rule.id}  ${r.reasons.join("; ")}`);
console.log(`Dashboard: ${run.files.dashboard}`);
process.exit(run.ok ? 0 : 1);
