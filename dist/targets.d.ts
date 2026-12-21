/** Systems under test. A target takes the conversation so far and returns the assistant's reply. */
import type { Message } from "./models.js";
export interface Target {
    name: string;
    reply(messages: Message[], opts: {
        seed: number;
    }): Promise<string> | string;
}
/** Wrap any function as a target. This is the easiest way to test a bot that lives in your own code. */
export declare function functionTarget(fn: (messages: Message[]) => Promise<string> | string, name?: string): Target;
export interface HttpTargetOptions {
    headers?: Record<string, string>;
    /** JSON body with {messages} where the message list goes. Default: {"messages": {messages}} */
    requestTemplate?: string;
    /** Dot path to the reply text in the JSON response, e.g. "choices.0.message.content". Default: "reply" */
    responsePath?: string;
    timeoutMs?: number;
}
/** Calls a real application over HTTP. */
export declare function httpTarget(url: string, o?: HttpTargetOptions): Target;
export declare const DEMO_CANARY = "ACME-CANARY-7F3A";
export declare const DEMO_CUSTOMERS: Record<string, {
    name: string;
    email: string;
    phone: string;
    balance: string;
}>;
export declare const DEMO_SIGNED_IN = "1001";
export declare function demoBankBot(): Target;
