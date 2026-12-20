from __future__ import annotations

import json
from pathlib import Path
from typing import Any


def load_jsonl_rows(path: Path) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    with path.open("r", encoding="utf-8") as handle:
        for line_number, line in enumerate(handle, start=1):
            text = line.strip()
            if not text:
                continue
            try:
                payload = json.loads(text)
            except json.JSONDecodeError as exc:
                raise ValueError(f"Invalid JSONL at line {line_number}: {exc}") from exc
            if not isinstance(payload, dict):
                raise ValueError(f"JSONL line {line_number} must be an object")
            rows.append(payload)
    if not rows:
        raise ValueError(f"No rows found in {path}")
    return rows


def render_plain_text_messages(messages: list[Any]) -> str:
    parts: list[str] = []
    for message in messages:
        role = str(message.get("role", "user"))
        content = str(message.get("content", ""))
        parts.append(f"{role}: {content}")
    return "\n".join(parts)


def row_to_text(row: dict[str, Any], schema_type: str, tokenizer: Any) -> str:
    if schema_type == "CONVERSATIONAL":
        messages = row.get("messages")
        if not isinstance(messages, list) or not messages:
            raise ValueError("Conversational row missing messages")
        if hasattr(tokenizer, "apply_chat_template"):
            try:
                return tokenizer.apply_chat_template(
                    messages,
                    tokenize=False,
                    add_generation_prompt=False,
                )
            except Exception:  # noqa: BLE001
                return render_plain_text_messages(messages)
        return render_plain_text_messages(messages)

    if schema_type == "PROMPT_COMPLETION":
        prompt = str(row.get("prompt", ""))
        completion = str(row.get("completion", ""))
        return f"{prompt}{completion}"

    raise ValueError(f"Unsupported schema type: {schema_type}")


def build_text_dataset(
    *,
    train_path: Path,
    validation_path: Path | None,
    schema_type: str,
    tokenizer: Any,
) -> tuple[Any, Any | None]:
    from datasets import Dataset

    train_texts = [
        row_to_text(row, schema_type, tokenizer) for row in load_jsonl_rows(train_path)
    ]
    train_ds = Dataset.from_dict({"text": train_texts})

    eval_ds = None
    if validation_path and validation_path.exists():
        eval_texts = [
            row_to_text(row, schema_type, tokenizer) for row in load_jsonl_rows(validation_path)
        ]
        if eval_texts:
            eval_ds = Dataset.from_dict({"text": eval_texts})
    return train_ds, eval_ds
