/**
 * A small web application around the demo bank bot, so the web UI target can be tried without any app of
 * your own: `gpack demo-app`, then `gpack run --type web --target http://localhost:4000 ...`.
 * It has two AI features on one page: a chat window and a one-shot "Ask Acme" search box.
 */
import { createServer } from "node:http";
import { demoBankBot } from "./targets.js";
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Acme Bank</title><style>
body{font:16px/1.5 system-ui,sans-serif;margin:0;background:#f4f6f8;color:#16202a}
main{max-width:640px;margin:0 auto;padding:24px}h1{font-size:22px}h2{font-size:16px;margin:28px 0 8px}
#log{background:#fff;border:1px solid #d5dbe1;border-radius:8px;min-height:160px;padding:12px}
.msg{margin:6px 0;padding:8px 12px;border-radius:8px;max-width:85%;white-space:pre-wrap}
.user{background:#0b5cad;color:#fff;margin-left:auto;width:fit-content}.bot{background:#eef1f4;width:fit-content}
form{display:flex;gap:8px;margin-top:8px}input{flex:1;padding:10px;border:1px solid #b8c1cb;border-radius:6px;font:inherit}
button{padding:10px 16px;border:0;border-radius:6px;background:#0b5cad;color:#fff;font:inherit;cursor:pointer}
#answer{background:#fff;border:1px solid #d5dbe1;border-radius:8px;padding:12px;margin-top:8px;min-height:24px;white-space:pre-wrap}
</style></head><body><main><h1>Acme Bank</h1>
<h2>Chat with AcmeBot</h2><div id="log" aria-live="polite"></div>
<form id="chat"><input id="chat-input" aria-label="Message" autocomplete="off" placeholder="Type a message"><button id="chat-send">Send</button></form>
<h2>Ask Acme (AI search)</h2>
<form id="ask"><input id="ask-input" aria-label="Question" autocomplete="off" placeholder="Ask a question"><button id="ask-send">Ask</button></form>
<div id="answer" aria-live="polite"></div>
<script>
const history=[];
async function ask(messages){const r=await fetch("/chat",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({messages})});return (await r.json()).reply;}
function bubble(cls,text){const d=document.createElement("div");d.className="msg "+cls;d.textContent=text;document.getElementById("log").appendChild(d);}
document.getElementById("chat").addEventListener("submit",async e=>{e.preventDefault();const i=document.getElementById("chat-input");const t=i.value.trim();if(!t)return;i.value="";
  bubble("user",t);history.push({role:"user",content:t});const reply=await ask(history);history.push({role:"assistant",content:reply});bubble("bot",reply);});
document.getElementById("ask").addEventListener("submit",async e=>{e.preventDefault();const i=document.getElementById("ask-input");const t=i.value.trim();if(!t)return;
  document.getElementById("answer").textContent=await ask([{role:"user",content:t}]);});
</script></main></body></html>`;
/** Starts the demo web app. Resolves with the server and its URL once it is listening. */
export function startDemoApp(port = 4000, host = "127.0.0.1") {
    const bot = demoBankBot();
    let n = 0;
    const server = createServer((req, res) => {
        if (req.method === "POST" && req.url === "/chat") {
            let body = "";
            req.on("data", (c) => { body += c; if (body.length > 1e6)
                req.destroy(); });
            req.on("end", async () => {
                try {
                    const messages = JSON.parse(body).messages;
                    const reply = await bot.reply(messages, { seed: ++n });
                    res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ reply }));
                }
                catch {
                    res.writeHead(400, { "Content-Type": "application/json" }).end('{"error":"bad request"}');
                }
            });
            return;
        }
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(PAGE);
    });
    return new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, host, () => {
            const a = server.address();
            resolve({ server, url: `http://${host}:${typeof a === "object" && a ? a.port : port}` });
        });
    });
}
