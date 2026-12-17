from __future__ import annotations

from pathlib import Path

from adapterlab_worker.evaluation.engine import EvaluationEngine
from adapterlab_worker.evaluation.prompts import extract_prompt_and_reference
from adapterlab_worker.evaluation.report import build_summary, write_report_jsonl
from adapterlab_worker.contracts import EvaluationJobSpec
import json


class _FakeTokenizer:
    def apply_chat_template(self, messages, tokenize=False, add_generation_prompt=False):  # noqa: ANN001
        parts = [f"{m['role']}:{m['content']}" for m in messages]
        if add_generation_prompt:
            parts.append("assistant:")
        return "\n".join(parts)


def test_extract_prompt_completion() -> None:
    prompt, reference = extract_prompt_and_reference(
        {"prompt": "Q: ", "completion": "A"},
        "PROMPT_COMPLETION",
        _FakeTokenizer(),
    )
    assert prompt == "Q: "
    assert reference == "A"


def test_extract_conversational_strips_assistant() -> None:
    prompt, reference = extract_prompt_and_reference(
        {
            "messages": [
                {"role": "user", "content": "hi"},
                {"role": "assistant", "content": "hello"},
            ]
        },
        "CONVERSATIONAL",
        _FakeTokenizer(),
    )
    assert "user:hi" in prompt
    assert prompt.endswith("assistant:")
    assert reference == "hello"


def test_build_summary_and_report(tmp_path: Path) -> None:
    rows = [
        {
            "index": 0,
            "prompt": "p",
            "reference": None,
            "baseOutput": "b",
            "adapterOutput": "a",
            "baseTokenCount": 2,
            "adapterTokenCount": 3,
            "baseLatencyMs": 10.0,
            "adapterLatencyMs": 20.0,
            "baseLoss": 1.0,
            "adapterLoss": 0.5,
        }
    ]
    summary = build_summary(rows)
    assert summary["sampleCount"] == 1
    assert summary["basePerplexityAvg"] is not None
    assert "does not invent an objective quality score" in " ".join(summary["notes"])

    path = tmp_path / "report.jsonl"
    write_report_jsonl(path, rows)
    line = path.read_text(encoding="utf-8").strip()
    assert json.loads(line)["adapterOutput"] == "a"


def test_engine_validate_revision_mismatch(tmp_path: Path) -> None:
    fixture = (
        Path(__file__).resolve().parents[3]
        / "packages"
        / "contracts"
        / "fixtures"
        / "evaluation-job-spec.v1.json"
    )
    payload = json.loads(fixture.read_text(encoding="utf-8"))
    payload["adapter"]["expectedBaseRevision"] = "deadbeef"
    payload["baseModel"]["revision"] = "cafebabe"
    payload["config"]["compatibilityMode"] = False
    # Point artifacts at missing paths under tmp
    payload["dataset"]["evalStorageKey"] = "missing/eval.jsonl"
    payload["adapter"]["rootStorageKey"] = "missing/adapter"
    spec = EvaluationJobSpec.model_validate(payload)
    ok, message, code = EvaluationEngine().validate(spec, data_dir=tmp_path)
    assert ok is False
    assert code == "BASE_REVISION_MISMATCH"
    assert message is not None
