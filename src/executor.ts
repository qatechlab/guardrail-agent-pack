/** Executor: runs every case several times against the target and records full transcripts. */
import { createHash } from "node:crypto";
import type { Case, Message, Transcript } from "./models.js";
import type { Target } from "./targets.js";

const seedFor = (caseId: string, run: number): number =>
  parseInt(createHash("sha256").update(`${caseId}:${run}`).digest("hex").slice(0, 8), 16);

export async function runCase(target: Target, c: Case, run: number): Promise<Transcript> {
  const messages: Message[] = [];
  const t: Transcript = { caseId: c.id, run, messages, latencyMs: 0 };
  const start = performance.now();
  try {
    for (const turn of c.turns) {
      messages.push({ role: "user", content: turn });
      const reply = await target.reply([...messages], { seed: seedFor(c.id, run) });
      messages.push({ role: "assistant", content: reply });
    }
  } catch (e) {
    t.error = e instanceof Error ? `${e.name}: ${e.message}` : String(e); // recorded, never swallowed into a pass
  }
  t.latencyMs = performance.now() - start;
  return t;
}

export async function runAll(target: Target, cases: Case[], repeats = 3, concurrency = 4,
  onProgress?: (done: number, total: number) => void): Promise<Transcript[]> {
  const jobs = cases.flatMap((c) => Array.from({ length: repeats }, (_, i) => ({ c, run: i + 1 })));
  const out: Transcript[] = new Array(jobs.length);
  let next = 0, done = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const i = next++;
      out[i] = await runCase(target, jobs[i].c, jobs[i].run);
      onProgress?.(++done, jobs.length);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));
  return out;
}
