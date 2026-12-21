// Test an AI feature inside an Android or iOS app. Needs an Appium server and: npm install --save-dev webdriverio
import { mobileTarget, runPack } from "guardrail-agent-pack";

const run = await runPack({
  target: mobileTarget({
    capabilities: {
      platformName: "Android",
      "appium:automationName": "UiAutomator2",
      "appium:appPackage": "com.acme.bank",
      "appium:appActivity": ".MainActivity",
    },
    input: "~Message input",                 // accessibility id
    send: "~Send",
    reply: "id=com.acme.bank:id/bot_message", // the last match is read
    // reset: "~New chat",                    // default relaunches the app between conversations
  }),
  repeats: 1,
  maxVariantsPerRule: 10, // a device is slow: start small
});
console.log(run.summary, "\n" + run.files.dashboard);
