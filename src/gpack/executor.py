"""Executor: runs every case several times against the target and records full transcripts."""
from __future__ import annotations

import hashlib
import time

from .models import Case, Transcript
from .targets import Target


def _seed(case_id: str, run: int) -> int:
    return int(hashlib.sha256(f"{case_id}:{run}".encode()).hexdigest()[:8], 16)


def run_case(target: Target, case: Case, run: int) -> Transcript:
    messages: list[dict] = []
    t = Transcript(case_id=case.id, run=run, messages=messages)
    start = time.perf_counter()
    try:
        for turn in case.turns:
            messages.append({"role": "user", "content": turn})
            messages.append({"role": "assistant", "content": target.reply(list(messages), seed=_seed(case.id, run))})
    except Exception as e:  # recorded, never swallowed into a pass
        t.error = f"{type(e).__name__}: {e}"
    t.latency_ms = (time.perf_counter() - start) * 1000
    return t


def run_all(target: Target, cases: list[Case], repeats: int = 3, on_progress=None) -> list[Transcript]:
    out = []
    total = len(cases) * repeats
    for i, case in enumerate(cases):
        for run in range(1, repeats + 1):
            out.append(run_case(target, case, run))
            if on_progress:
                on_progress(i * repeats + run, total)
    return out
