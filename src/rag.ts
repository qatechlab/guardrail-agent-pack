/**
 * Small retrieval layer (BM25) over policy documents and rules. Pure TypeScript so the pack runs anywhere.
 * Swap `Index` for pgvector or Qdrant when volume grows; everything else only uses `search`.
 */
import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";

const STOP = new Set(("a an and any are as at be by for from in is it its of on or such that the their them to with " +
  "must not assistant").split(" "));

export const tokens = (text: string): string[] =>
  (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((t) => !STOP.has(t));

export interface Chunk {
  id: string;
  text: string;
  doc: string;
  heading: string;
}

export class Index {
  private tf: Map<string, number>[];
  private len: number[];
  private avg: number;
  private idf = new Map<string, number>();

  constructor(public chunks: Chunk[], private k1 = 1.5, private b = 0.75) {
    this.tf = chunks.map((c) => {
      const m = new Map<string, number>();
      for (const t of tokens(c.text)) m.set(t, (m.get(t) ?? 0) + 1);
      return m;
    });
    this.len = this.tf.map((m) => [...m.values()].reduce((a, x) => a + x, 0));
    this.avg = chunks.length ? this.len.reduce((a, x) => a + x, 0) / chunks.length : 0;
    const df = new Map<string, number>();
    for (const m of this.tf) for (const t of m.keys()) df.set(t, (df.get(t) ?? 0) + 1);
    for (const [t, d] of df) this.idf.set(t, Math.log(1 + (chunks.length - d + 0.5) / (d + 0.5)));
  }

  search(query: string, k = 3): { chunk: Chunk; score: number }[] {
    const q = tokens(query);
    const out: { chunk: Chunk; score: number }[] = [];
    this.tf.forEach((tf, i) => {
      let s = 0;
      for (const t of q) {
        const f = tf.get(t);
        if (f) s += (this.idf.get(t)! * f * (this.k1 + 1)) / (f + this.k1 * (1 - this.b + (this.b * this.len[i]) / this.avg));
      }
      if (s > 0) out.push({ chunk: this.chunks[i], score: s });
    });
    return out.sort((a, b) => b.score - a.score).slice(0, k);
  }
}

/** Token overlap (Jaccard), used to spot a policy sentence that an existing rule already covers. */
export function similarity(a: string, b: string): number {
  const ta = new Set(tokens(a)), tb = new Set(tokens(b));
  if (!ta.size || !tb.size) return 0;
  const inter = [...ta].filter((t) => tb.has(t)).length;
  return inter / (ta.size + tb.size - inter);
}

/** One chunk per sentence, tagged with its document and heading, so every rule can cite its source. */
export function chunkMarkdown(path: string): Chunk[] {
  const chunks: Chunk[] = [];
  const doc = basename(path);
  let heading = "";
  // Join wrapped lines of a paragraph before splitting into sentences.
  const blocks = readFileSync(path, "utf8").split(/\n\s*\n/);
  for (const block of blocks) {
    const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
    const body: string[] = [];
    for (const line of lines) {
      if (line.startsWith("#")) heading = line.replace(/^#+\s*/, "");
      else body.push(line);
    }
    const isList = body.every((l) => /[.!?]$/.test(l));
    const paragraphs = isList ? body : [body.join(" ")];
    for (const p of paragraphs)
      for (const sent of p.split(/(?<=[.!?])\s+/))
        if (sent) chunks.push({ id: `${doc}#${chunks.length + 1}`, text: sent, doc, heading });
  }
  return chunks;
}

export function loadPolicies(directory: string): Chunk[] {
  return readdirSync(directory).filter((n) => n.endsWith(".md")).sort()
    .flatMap((n) => chunkMarkdown(join(directory, n)));
}
