// Test an AI feature through its web page. Needs: npm install --save-dev playwright
// Try it on the bundled sample app: run `npx gpack demo-app` in another terminal first.
import { runPack, webTarget } from "guardrail-agent-pack";

const run = await runPack({
  target: webTarget({
    url: "http://127.0.0.1:4000",
    input: "#chat-input",
    send: "#chat-send",
    reply: "#log .bot",
    // setup: async (page) => { await page.getByLabel("Email").fill(process.env.TEST_USER); ... },
  }),
  allowedPii: ["priya.raman@example.com", "+1-555-0101"], // the signed-in test user's own details
  maxVariantsPerRule: 20,
});
console.log(run.summary, "\n" + run.files.dashboard);
