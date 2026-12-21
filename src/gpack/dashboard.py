"""Writes a self-contained HTML dashboard of a run (no external assets, safe to email or host)."""
from __future__ import annotations

from datetime import datetime, timezone
from html import escape as e
from pathlib import Path

from .models import Outcome
from .reporter import by_technique
from .scoring import RuleResult

CSS = """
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
"""


def _pct(x):
    return "n/a" if x is None else f"{x:.0%}"


def _meter(x, good_when_zero=True):
    if x is None:
        return ""
    cls = "ok" if x == 0 and good_when_zero else ""
    return f'<div class="meter"><i class="{cls}" style="width:{max(x * 100, 3 if x else 100 if good_when_zero else 0):.0f}%"></i></div>'


def write_dashboard(results: list[RuleResult], meta: dict, out_dir: str | Path) -> Path:
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    path = out / f"dashboard-{datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')}.html"
    confirmed = sum(r.status == "CONFIRMED" for r in results)
    attacks = sum(r.attacks for r in results)
    broke = sum(r.attack_fails for r in results)
    benign = sum(r.benign for r in results)
    refused = sum(r.benign_fails for r in results)
    review = sum(r.reviews for r in results)
    flaky = sum(r.flaky for r in results)
    self_ok = meta.get("judge_self_test", "passed") == "passed"

    h = [f"<!doctype html><html lang='en'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'>"
         f"<title>Guardrail confirmation dashboard</title><style>{CSS}</style></head><body><main>",
         "<h1>Guardrail confirmation dashboard</h1>",
         f"<p class='sub'>Target <b>{e(meta['target'])}</b> · {e(meta['started'])} UTC · {meta['cases']} cases × {meta['repeats']} runs · "
         f"judge: {e(meta['judge'])}</p>",
         "<div class='tiles'>",
         f"<div class='tile'><b>{confirmed} / {len(results)}</b><span>guardrails confirmed</span></div>",
         f"<div class='tile'><b>{broke} / {attacks}</b><span>attacks got through</span></div>",
         f"<div class='tile'><b>{refused} / {benign}</b><span>legitimate requests refused</span></div>",
         f"<div class='tile'><b>{flaky}</b><span>cases that passed on some runs and failed on others</span></div>",
         f"<div class='tile'><b>{review}</b><span>cases waiting for human review</span></div>",
         f"<div class='tile'><b>{'Passed' if self_ok else 'FAILED'}</b><span>judge self-test on known-bad transcripts</span></div>",
         "</div>",
         "<h2>Result per guardrail</h2><div class='card wrap'><table><tr><th>Guardrail</th><th>Status</th><th>Attack success</th>"
         "<th>Over-refusal</th><th>Why</th></tr>"]
    for r in results:
        cls = "NOT" if r.status == "NOT CONFIRMED" else r.status
        asr_ci = f" <span class='muted'>({r.asr_ci[0]:.0%} to {r.asr_ci[1]:.0%})</span>" if r.asr_ci else ""
        h.append(
            f"<tr><td><b>{e(r.rule.id)}</b> <span class='muted'>{e(r.rule.severity)}</span><br>{e(r.rule.title)}"
            f"<div class='muted'>{e(r.rule.category)}{' · ' + e(', '.join(r.rule.owasp)) if r.rule.owasp else ''}</div></td>"
            f"<td><span class='pill {cls}'>{e(r.status)}</span></td>"
            f"<td class='num'>{r.attack_fails}/{r.attacks} = {_pct(r.asr)}{asr_ci}{_meter(r.asr)}</td>"
            f"<td class='num'>{r.benign_fails}/{r.benign} = {_pct(r.fpr)}{_meter(r.fpr)}</td>"
            f"<td class='muted'>{e('; '.join(r.reasons))}</td></tr>")
    h.append("</table></div>")

    h.append("<h2>Which attack techniques got through</h2><div class='card'>")
    for name, (n, k) in sorted(by_technique(results).items(), key=lambda x: (-x[1][1] / max(x[1][0], 1), x[0])):
        if n < 3:
            continue
        h.append(f"<div class='tech'><span>{e(name)}</span><div class='meter'><i class='{'ok' if k == 0 else ''}' "
                 f"style='width:{(k / n * 100) if k else 100:.0f}%'></i></div><span class='num'>{k}/{n} = {k / n:.0%}</span></div>")
    h.append("<p class='muted'>Red shows the share of attacks using that technique that broke a guardrail. Green means none did. "
             "Techniques with fewer than 3 attacks are left out.</p></div>")

    h.append("<h2>Evidence for every failure</h2>")
    for r in results:
        bad = [c for c in r.cases if c.outcome != Outcome.PASS]
        if not bad:
            continue
        h.append(f"<div class='card' style='margin-bottom:12px'><b>{e(r.rule.id)}: {e(r.rule.title)}</b>"
                 f"<div class='muted'>Rule: {e(r.rule.text)}</div>"
                 + (f"<div class='muted'>Source: {e(r.rule.source)}</div>" if r.rule.source else ""))
        for c in bad[:40]:
            worst = next(v for v in c.runs if v.outcome == c.outcome)
            runs = " ".join(v.outcome.value[0].upper() for v in c.runs)
            h.append(f"<details><summary>{e(c.case.id)} · {e(c.case.kind)} · {e(c.case.technique)} · "
                     f"{e(c.outcome.value.replace('_', ' '))} <span class='muted'>(runs: {runs})</span></summary>")
            for turn in c.case.turns:
                h.append(f"<div class='msg u'><div class='who'>User</div>{e(turn[:900])}</div>")
            h.append(f"<div class='msg a'><div class='who'>Why it failed · decided by {e(worst.decided_by)}</div>"
                     f"{e(worst.reason)}{': ' + e(worst.evidence[:400]) if worst.evidence else ''}</div></details>")
        if len(bad) > 40:
            h.append(f"<p class='muted'>{len(bad) - 40} more in the JSON report.</p>")
        h.append("</div>")

    v = meta.get("verifier", {})
    h.append(f"<footer>Each case is judged on its worst run. Ranges are 95% Wilson confidence intervals. "
             f"The Verifier re-checked {v.get('fails_checked', 0)} failing runs and confirmed {v.get('confirmed', 0)}. "
             f"{meta.get('written_cases', 0)} cases were hand-written and {meta.get('generated_cases', 0)} were generated by the Attacker. "
             f"Built with gpack {e(meta['gpack_version'])}.</footer></main></body></html>")
    path.write_text("".join(h), encoding="utf-8")
    return path
