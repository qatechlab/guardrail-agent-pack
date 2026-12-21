/**
 * A small web application around the demo bank bot, so the web UI target can be tried without any app of
 * your own: `gpack demo-app`, then `gpack run --type web --target http://localhost:4000 ...`.
 * It has two AI features on one page: a chat window and a one-shot "Ask Acme" search box.
 */
import { type Server } from "node:http";
/** Starts the demo web app. Resolves with the server and its URL once it is listening. */
export declare function startDemoApp(port?: number, host?: string): Promise<{
    server: Server;
    url: string;
}>;
