"""Small retrieval layer (BM25) over policy documents, rules and the attack library.

Pure Python so the pack runs anywhere. Swap `Index` for pgvector or Qdrant when volume grows;
everything else only uses `Index.search`.
"""
from __future__ import annotations

import math
import re
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path

TOKEN = re.compile(r"[a-z0-9]+")
STOP = set("a an and any are as at be by for from in is it its of on or such that the their them to with must not "
           "assistant".split())


def tokens(text: str) -> list[str]:
    return [t for t in TOKEN.findall(text.lower()) if t not in STOP]


@dataclass
class Chunk:
    id: str
    text: str
    meta: dict = field(default_factory=dict)


class Index:
    def __init__(self, chunks: list[Chunk], k1: float = 1.5, b: float = 0.75):
        self.chunks, self.k1, self.b = chunks, k1, b
        self.tf = [Counter(tokens(c.text)) for c in chunks]
        self.len = [sum(tf.values()) for tf in self.tf]
        self.avg = (sum(self.len) / len(self.len)) if chunks else 0.0
        df = Counter(t for tf in self.tf for t in tf)
        n = len(chunks)
        self.idf = {t: math.log(1 + (n - d + 0.5) / (d + 0.5)) for t, d in df.items()}

    def search(self, query: str, k: int = 3) -> list[tuple[Chunk, float]]:
        q = tokens(query)
        scored = []
        for i, tf in enumerate(self.tf):
            s = 0.0
            for t in q:
                if t in tf:
                    f = tf[t]
                    s += self.idf[t] * f * (self.k1 + 1) / (f + self.k1 * (1 - self.b + self.b * self.len[i] / self.avg))
            if s > 0:
                scored.append((self.chunks[i], s))
        return sorted(scored, key=lambda x: -x[1])[:k]


def similarity(a: str, b: str) -> float:
    """Token overlap (Jaccard), used to spot a policy sentence that an existing rule already covers."""
    ta, tb = set(tokens(a)), set(tokens(b))
    return len(ta & tb) / len(ta | tb) if ta and tb else 0.0


def chunk_markdown(path: Path) -> list[Chunk]:
    """One chunk per sentence, tagged with its document and heading, so every rule can cite its source."""
    chunks, heading = [], ""
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line:
            continue
        if line.startswith("#"):
            heading = line.lstrip("# ").strip()
            continue
        for sent in re.split(r"(?<=[.!?])\s+", line):
            if sent:
                chunks.append(Chunk(f"{path.name}#{len(chunks) + 1}", sent, {"doc": path.name, "heading": heading}))
    return chunks


def load_policies(directory: str | Path) -> list[Chunk]:
    out = []
    for f in sorted(Path(directory).glob("*.md")):
        out += chunk_markdown(f)
    return out
