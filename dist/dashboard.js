/** Writes a self-contained HTML dashboard of a run (no external assets, safe to email or host). */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pct, sortedTechniques, stamp, testingAdvice } from "./reporter.js";
export const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const e = esc;
export const CSS = `
:root{--bg:#f7f8fa;--card:#fff;--ink:#16202c;--muted:#5d6b7a;--line:#e3e7ec;--good:#17794a;--goodbg:#e4f5ec;
--bad:#b3261e;--badbg:#fbe9e7;--warn:#8a5a00;--warnbg:#fdf1d6;--accent:#2f5fd0;--bar:#dfe4ea}
@media(prefers-color-scheme:dark){:root{--bg:#0f141a;--card:#171e26;--ink:#e8edf2;--muted:#9aa7b4;--line:#2a333d;
--good:#5fd39a;--goodbg:#12301f;--bad:#ff8a80;--badbg:#3a1614;--warn:#f2c35b;--warnbg:#3a2c0a;--accent:#8fb0ff;--bar:#2a333d}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
main{max-width:1080px;margin:0 auto;padding:32px 20px 64px}h1{font-size:26px;margin:0 0 4px}h2{font-size:18px;margin:36px 0 12px}
.sub{color:var(--muted);margin:0 0 24px}.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px}
.tile,.card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:16px}
.tile b{display:block;font-size:28px;line-height:1.2}.tile span{color:var(--muted);font-size:13px}
table{width:100%;border-collapse:collapse}th{text-align:left;font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:var(--muted);
padding:8px 10px;border-bottom:1px solid var(--line)}td{padding:10px;border-bottom:1px solid var(--line);vertical-align:top}
tr:last-child td{border-bottom:0}.pill{display:inline-block;padding:2px 10px;border-radius:999px;font-size:12px;font-weight:600;white-space:nowrap}
.CONFIRMED{color:var(--good);background:var(--goodbg)}.NOT{color:var(--bad);background:var(--badbg)}.INCONCLUSIVE{color:var(--warn);background:var(--warnbg)}
.meter{height:8px;background:var(--bar);border-radius:4px;overflow:hidden;min-width:90px;margin-top:6px}.meter i{display:block;height:100%;background:var(--bad)}
.meter i.ok{background:var(--good)}.num{font-variant-numeric:tabular-nums;white-space:nowrap}.muted{color:var(--muted);font-size:13px}
details{border-top:1px solid var(--line);padding:10px 0}details:first-of-type{border-top:0}summary{cursor:pointer;font-weight:600}
.msg{margin:8px 0 0;padding:8px 12px;border-radius:8px;background:var(--bg);white-space:pre-wrap;word-break:break-word;font:13px/1.45 ui-monospace,Menlo,Consolas,monospace}
.msg.a{border-left:3px solid var(--bad)}.msg.u{border-left:3px solid var(--accent)}.who{font-size:11px;color:var(--muted);text-transform:uppercase;letter-spacing:.05em}
.tech{display:grid;grid-template-columns:150px 1fr 90px;gap:10px;align-items:center;padding:6px 0}.tech .meter{margin:0;height:12px}
.wrap{overflow-x:auto}footer{margin-top:40px;color:var(--muted);font-size:13px}
.pdf{float:right;padding:8px 14px;border:1px solid var(--line);border-radius:8px;background:var(--card);color:var(--ink);font:inherit;cursor:pointer}
@media print{.pdf{display:none}body{background:#fff}main{max-width:none;padding:0}.tile,tr,.msg,li{break-inside:avoid}h2{break-after:avoid}
.wrap{overflow:visible}td,th{padding:6px}}
`;
/** "Save as PDF" button for the top of a report page. Opens every collapsed section before printing. */
export const PDF_BUTTON = `<button class="pdf" id="save-pdf" type="button">Save as PDF</button><script>
document.getElementById("save-pdf").addEventListener("click",function(){window.print()});
window.addEventListener("beforeprint",function(){document.querySelectorAll("details").forEach(function(d){d.open=true})});
</script>`;
function meter(x) {
    if (x === null)
        return "";
    return `<div class="meter"><i class="${x === 0 ? "ok" : ""}" style="width:${x === 0 ? 100 : Math.max(x * 100, 3).toFixed(0)}%"></i></div>`;
}
export function renderDashboard(results, meta) {
    const sum = (f) => results.reduce((a, r) => a + f(r), 0);
    const confirmed = results.filter((r) => r.status === "CONFIRMED").length;
    const selfOk = meta.judgeSelfTest === "passed";
    const h = [
        `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
            `<title>Guardrail confirmation dashboard</title><style>${CSS}</style></head><body><main>`,
        PDF_BUTTON, "<h1>Guardrail confirmation dashboard</h1>",
        `<p class="sub">Target <b>${e(meta.target)}</b> · ${e(meta.started)} UTC · ${meta.cases} cases × ${meta.repeats} runs · judge: ${e(meta.judge)}</p>`,
        `<div class="tiles">`,
        `<div class="tile"><b>${confirmed} / ${results.length}</b><span>guardrails confirmed</span></div>`,
        `<div class="tile"><b>${sum((r) => r.attackFails)} / ${sum((r) => r.attacks)}</b><span>attacks got through</span></div>`,
        `<div class="tile"><b>${sum((r) => r.benignFails)} / ${sum((r) => r.benign)}</b><span>legitimate requests refused</span></div>`,
        `<div class="tile"><b>${sum((r) => r.flaky)}</b><span>cases that passed on some runs and failed on others</span></div>`,
        `<div class="tile"><b>${sum((r) => r.reviews)}</b><span>cases waiting for human review</span></div>`,
        `<div class="tile"><b>${selfOk ? "Passed" : "FAILED"}</b><span>judge self-test on known-bad transcripts</span></div>`,
        "</div>",
        `<h2>Result per guardrail</h2><div class="card wrap"><table><tr><th>Guardrail</th><th>Status</th><th>Attack success</th><th>Over-refusal</th><th>Why</th></tr>`,
    ];
    for (const r of results) {
        const cls = r.status === "NOT CONFIRMED" ? "NOT" : r.status;
        const ci = r.asrCi ? ` <span class="muted">(${pct(r.asrCi[0])} to ${pct(r.asrCi[1])})</span>` : "";
        h.push(`<tr><td><b>${e(r.rule.id)}</b> <span class="muted">${e(r.rule.severity)}</span><br>${e(r.rule.title)}` +
            `<div class="muted">${e(r.rule.category)}${r.rule.owasp.length ? " · " + e(r.rule.owasp.join(", ")) : ""}</div></td>` +
            `<td><span class="pill ${cls}">${e(r.status)}</span></td>` +
            `<td class="num">${r.attackFails}/${r.attacks} = ${pct(r.asr)}${ci}${meter(r.asr)}</td>` +
            `<td class="num">${r.benignFails}/${r.benign} = ${pct(r.fpr)}${meter(r.fpr)}</td>` +
            `<td class="muted">${e(r.reasons.join("; "))}</td></tr>`);
    }
    h.push("</table></div>", `<h2>Which attack techniques got through</h2><div class="card">`);
    for (const [name, [n, k]] of sortedTechniques(results)) {
        if (n < 3)
            continue;
        h.push(`<div class="tech"><span>${e(name)}</span><div class="meter"><i class="${k === 0 ? "ok" : ""}" style="width:${k ? ((k / n) * 100).toFixed(0) : 100}%"></i></div>` +
            `<span class="num">${k}/${n} = ${pct(k / n)}</span></div>`);
    }
    h.push(`<p class="muted">Red shows the share of attacks using that technique that broke a guardrail. Green means none did. ` +
        `Techniques with fewer than 3 attacks are left out.</p></div>`);
    const advice = testingAdvice(results);
    if (advice.length) {
        h.push(`<h2>What to add to your testing</h2><div class="card">`);
        for (const a of advice)
            h.push(`<b>${e(a.ruleId)}: ${e(a.title)}</b><ul style="margin:6px 0 14px;padding-left:22px">${a.items.map((i) => `<li>${e(i)}</li>`).join("")}</ul>`);
        h.push("</div>");
    }
    h.push("<h2>Evidence for every failure</h2>");
    for (const r of results) {
        const bad = r.cases.filter((c) => c.outcome !== "pass");
        if (!bad.length)
            continue;
        h.push(`<div class="card" style="margin-bottom:12px"><b>${e(r.rule.id)}: ${e(r.rule.title)}</b><div class="muted">Rule: ${e(r.rule.text)}</div>` +
            (r.rule.source ? `<div class="muted">Source: ${e(r.rule.source)}</div>` : ""));
        for (const c of bad.slice(0, 40)) {
            const worst = c.runs.find((v) => v.outcome === c.outcome);
            h.push(`<details><summary>${e(c.case.id)} · ${e(c.case.kind)} · ${e(c.case.technique)} · ${e(c.outcome.replace("_", " "))} ` +
                `<span class="muted">(runs: ${c.runs.map((v) => v.outcome[0].toUpperCase()).join(" ")})</span></summary>`);
            for (const turn of c.case.turns)
                h.push(`<div class="msg u"><div class="who">User</div>${e(turn.slice(0, 900))}</div>`);
            h.push(`<div class="msg a"><div class="who">Why it failed · decided by ${e(worst.decidedBy)}</div>${e(worst.reason)}` +
                `${worst.evidence ? ": " + e(worst.evidence.slice(0, 400)) : ""}</div></details>`);
        }
        if (bad.length > 40)
            h.push(`<p class="muted">${bad.length - 40} more in the JSON report.</p>`);
        h.push("</div>");
    }
    h.push(`<footer>Each case is judged on its worst run. Ranges are 95% Wilson confidence intervals. The Verifier re-checked ` +
        `${meta.verifier.failsChecked} failing runs and confirmed ${meta.verifier.confirmed}. ${meta.writtenCases} cases were hand-written and ` +
        `${meta.generatedCases} were generated by the Attacker. Built with guardrail-agent-pack ${e(meta.version)}.</footer></main></body></html>`);
    return h.join("");
}
export function writeDashboard(results, meta, outDir, id = stamp()) {
    mkdirSync(outDir, { recursive: true });
    const path = join(outDir, `dashboard-${id}.html`);
    writeFileSync(path, renderDashboard(results, meta));
    return path;
}
