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
/** Shared conversation logic for every UI driver: submit the text, wait for a new answer, wait for it to stop changing. */
export declare function uiSession(driver: UiDriver, s: UiSelectors): Session;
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
export declare function webTarget(o: WebTargetOptions): Target;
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
export declare function mobileTarget(o: MobileTargetOptions): Target;
