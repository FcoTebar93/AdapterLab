from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any


def build_summary(rows: list[dict[str, Any]], *, notes: list[str] | None = None) -> dict[str, Any]:
    sample_count = len(rows)
    base_token_count = sum(int(row["baseTokenCount"]) for row in rows)
    adapter_token_count = sum(int(row["adapterTokenCount"]) for row in rows)
    base_latency_total = sum(float(row["baseLatencyMs"]) for row in rows)
    adapter_latency_total = sum(float(row["adapterLatencyMs"]) for row in rows)

    base_losses = [float(row["baseLoss"]) for row in rows if row.get("baseLoss") is not None]
    adapter_losses = [
        float(row["adapterLoss"]) for row in rows if row.get("adapterLoss") is not None
    ]

    def avg(values: list[float]) -> float | None:
        if not values:
            return None
        return sum(values) / len(values)

    def perplexity(avg_loss: float | None) -> float | None:
        if avg_loss is None:
            return None
        try:
            return float(math.exp(avg_loss))
        except OverflowError:
            return None

    base_loss_avg = avg(base_losses)
    adapter_loss_avg = avg(adapter_losses)
    summary_notes = list(notes or [])
    summary_notes.append(
        "Side-by-side outputs are for qualitative comparison; "
        "AdapterLab does not invent an objective quality score."
    )
    summary_notes.append(
        "GPU generation can be nondeterministic even with a fixed seed; "
        "audit seed and config from the run record."
    )

    return {
        "sampleCount": sample_count,
        "baseTokenCount": base_token_count,
        "adapterTokenCount": adapter_token_count,
        "baseLatencyMsTotal": base_latency_total,
        "adapterLatencyMsTotal": adapter_latency_total,
        "baseLatencyMsAvg": (base_latency_total / sample_count) if sample_count else 0.0,
        "adapterLatencyMsAvg": (adapter_latency_total / sample_count) if sample_count else 0.0,
        "baseLossAvg": base_loss_avg,
        "adapterLossAvg": adapter_loss_avg,
        "basePerplexityAvg": perplexity(base_loss_avg),
        "adapterPerplexityAvg": perplexity(adapter_loss_avg),
        "notes": summary_notes,
    }


def write_report_jsonl(path: Path, rows: list[dict[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="\n") as handle:
        for row in rows:
            handle.write(json.dumps(row, ensure_ascii=False, separators=(",", ":")))
            handle.write("\n")
