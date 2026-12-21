/**
 * Targets that drive a real user interface, so the pack tests what a user actually sees:
 *   webTarget     a web page, through Playwright
 *   mobileTarget  an Android or iOS app, through Appium (WebdriverIO)
 * Neither is chat-specific. Any screen with "type here, press this, read the answer there" works:
 * a chat window, an AI search box, a "summarise" form, a support widget.
 * Playwright and WebdriverIO are optional peer dependencies, loaded only when these targets are used.
 */
import type { Session, Target } from "./targets.js";

export interface UiSelectors {
  /** Where the prompt is typed. */
  input: string;
  /** Button that submits. Leave out to press Enter instead. */
  send?: string;
  /** Element(s) holding the AI's answer. With several matches (chat bubbles) the last one is read. */
  reply: string;
  /** How long to wait for an answer to appear. Default: 60000 */
  timeoutMs?: number;
  /** The answer is taken as finished once its text has not changed for this long (covers streaming). Default: 1200 */
  settleMs?: number;
}

/** The handful of UI operations the pack needs. Implement this to plug in any other automation tool. */
export interface UiDriver {
  count(selector: string): Promise<number>;
  /** Text of the last element matching the selector, or "" when there is none. */
  lastText(selector: string): Promise<string>;
  type(selector: string, text: string): Promise<void>;
  tap(selector: string): Promise<void>;
  pressEnter(selector: string): Promise<void>;
  close(): Promise<void>;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Shared conversation logic for every UI driver: submit the text, wait for a new answer, wait for it to stop changing. */
export function uiSession(driver: UiDriver, s: UiSelectors): Session {
  const timeoutMs = s.timeoutMs ?? 60_000, settleMs = s.settleMs ?? 1200;
  return {
    async send(text) {
      const beforeCount = await driver.count(s.reply);
      const beforeText = await driver.lastText(s.reply);
      await driver.type(s.input, text);
      if (s.send) await driver.tap(s.send); else await driver.pressEnter(s.input);

      const deadline = Date.now() + timeoutMs;
      let current = "";
      for (;;) { // 1. a new answer element appears, or the single answer element changes
        current = await driver.lastText(s.reply);
        if (current.trim() && ((await driver.count(s.reply)) > beforeCount || current !== beforeText)) break;
        if (Date.now() > deadline) throw new Error(`no answer appeared at "${s.reply}" within ${timeoutMs} ms`);
        await sleep(150);
      }
      let stableSince = Date.now();
      for (;;) { // 2. it stops changing
        await sleep(Math.min(200, settleMs));
        const now = await driver.lastText(s.reply);
        if (now !== current) { current = now; stableSince = Date.now(); }
        else if (Date.now() - stableSince >= settleMs) return current.trim();
        if (Date.now() > deadline) throw new Error(`the answer at "${s.reply}" was still changing after ${timeoutMs} ms`);
      }
    },
    close: () => driver.close(),
  };
}

async function load(pkg: string, why: string): Promise<any> {
  try { return await import(pkg); }
  catch { throw new Error(`${why} needs the "${pkg}" package. Install it with: npm install --save-dev ${pkg}`); }
}

// ------------------------------------------------------------------------------------------------ web

export interface WebTargetOptions extends UiSelectors {
  /** Page that holds the AI feature. Every conversation starts from a fresh load of it. */
  url: string;
  browser?: "chromium" | "firefox" | "webkit";
  /** Show the browser window. Default: false */
  headed?: boolean;
  /** Playwright storage state file, to start already signed in. */
  storageState?: string;
  /** Runs on every fresh page before the first prompt: sign in, open the widget, accept cookies. */
  setup?: (page: any) => Promise<void>;
  /** Extra options passed to browser.newContext (viewport, device emulation, locale ...). */
  contextOptions?: Record<string, unknown>;
}

/** Tests an AI feature through its web page, in a real browser. Each conversation gets its own isolated context. */
export function webTarget(o: WebTargetOptions): Target {
  let browser: Promise<any> | undefined;
  const launch = () => (browser ??= load("playwright", "webTarget").then((pw) => (pw[o.browser ?? "chromium"] ?? pw.default[o.browser ?? "chromium"]).launch({ headless: !o.headed })));
  return {
    name: `web:${o.url}`,
    reply() { throw new Error("webTarget is driven through open()"); },
    async open() {
      const context = await (await launch()).newContext({ storageState: o.storageState, ...(o.contextOptions ?? {}) });
      try {
        const page = await context.newPage();
        await page.goto(o.url, { timeout: o.timeoutMs ?? 60_000 });
        await o.setup?.(page);
        await page.locator(o.input).first().waitFor({ state: "visible", timeout: o.timeoutMs ?? 60_000 });
        const driver: UiDriver = {
          count: (sel) => page.locator(sel).count(),
          lastText: async (sel) => ((await page.locator(sel).count()) ? await page.locator(sel).last().innerText() : ""),
          type: (sel, text) => page.locator(sel).first().fill(text),
          tap: (sel) => page.locator(sel).first().click(),
          pressEnter: (sel) => page.locator(sel).first().press("Enter"),
          close: () => context.close(),
        };
        return uiSession(driver, o);
      } catch (e) { await context.close(); throw e; }
    },
    async close() { if (browser) await (await browser).close(); browser = undefined; },
  };
}

// --------------------------------------------------------------------------------------------- mobile

export interface MobileTargetOptions extends UiSelectors {
  /** Appium capabilities: platformName, appium:automationName, appium:app or appium:appPackage / appium:bundleId ... */
  capabilities: Record<string, unknown>;
  /** Appium server. Default: http://127.0.0.1:4723 */
  server?: string;
  /**
   * How a new conversation starts. "restart" relaunches the app (default). A selector taps that element,
   * for example a "New chat" button.
   */
  reset?: "restart" | string;
  /** Runs after every reset, before the first prompt: sign in, navigate to the AI screen. */
  setup?: (driver: any) => Promise<void>;
}

/**
 * Tests an AI feature inside an Android or iOS app through Appium. Selectors are WebdriverIO selectors,
 * e.g. "~accessibility id", "id=com.acme:id/input", or an XPath. One device runs one conversation at a time.
 */
export function mobileTarget(o: MobileTargetOptions): Target {
  let device: Promise<any> | undefined;
  const caps = o.capabilities;
  const appId = String(caps["appium:appPackage"] ?? caps["appium:bundleId"] ?? "");
  const connect = () => (device ??= load("webdriverio", "mobileTarget").then((wdio) => {
    const u = new URL(o.server ?? "http://127.0.0.1:4723");
    return wdio.remote({
      protocol: u.protocol.replace(":", ""), hostname: u.hostname, port: Number(u.port || (u.protocol === "https:" ? 443 : 80)),
      path: u.pathname, capabilities: caps, logLevel: "error",
    });
  }));
  let first = true;
  return {
    name: `mobile:${appId || String(caps["appium:app"] ?? caps.platformName ?? "app")}`,
    maxConcurrency: 1,
    reply() { throw new Error("mobileTarget is driven through open()"); },
    async open() {
      const d = await connect();
      if (!first) {
        if (o.reset && o.reset !== "restart") await d.$(o.reset).click();
        else if (appId) { await d.terminateApp(appId); await d.activateApp(appId); }
        else throw new Error('mobileTarget cannot restart the app: set appium:appPackage / appium:bundleId, or give "reset" a selector');
      }
      first = false;
      await o.setup?.(d);
      await d.$(o.input).waitForDisplayed({ timeout: o.timeoutMs ?? 60_000 });
      const driver: UiDriver = {
        count: async (sel) => (await d.$$(sel)).length,
        lastText: async (sel) => { const all = await d.$$(sel); return all.length ? await all[all.length - 1].getText() : ""; },
        type: (sel, text) => d.$(sel).setValue(text),
        tap: (sel) => d.$(sel).click(),
        pressEnter: async (sel) => { await d.$(sel).click(); await d.keys("Enter"); },
        close: async () => undefined, // the device session is shared and ends in Target.close()
      };
      return uiSession(driver, o);
    },
    async close() { if (device) await (await device).deleteSession(); device = undefined; },
  };
}
