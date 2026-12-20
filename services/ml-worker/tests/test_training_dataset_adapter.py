from __future__ import annotations

import json
from pathlib import Path

from adapterlab_worker.training.dataset_adapter import load_jsonl_rows, row_to_text


class _FakeTokenizer:
    def apply_chat_template(self, messages, tokenize=False, add_generation_prompt=False):  # noqa: ANN001, FBT002
        return "|".join(f"{m['role']}:{m['content']}" for m in messages)


def test_load_and_render_conversational(tmp_path: Path) -> None:
    path = tmp_path / "train.jsonl"
    rows = [
        {
            "messages": [
                {"role": "user", "content": "Hi"},
                {"role": "assistant", "content": "Hello"},
            ]
        },
        {
            "messages": [
                {"role": "user", "content": "Bye"},
                {"role": "assistant", "content": "Later"},
            ]
        },
    ]
    path.write_text("\n".join(json.dumps(row) for row in rows) + "\n", encoding="utf-8")
    loaded = load_jsonl_rows(path)
    assert len(loaded) == 2
    text = row_to_text(loaded[0], "CONVERSATIONAL", _FakeTokenizer())
    assert "user:Hi" in text
    assert "assistant:Hello" in text


def test_prompt_completion_render() -> None:
    text = row_to_text(
        {"prompt": "Q: ", "completion": "A"},
        "PROMPT_COMPLETION",
        _FakeTokenizer(),
    )
    assert text == "Q: A"
