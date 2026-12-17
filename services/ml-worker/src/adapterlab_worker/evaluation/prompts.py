from __future__ import annotations

from typing import Any


def extract_prompt_and_reference(
    row: dict[str, Any],
    schema_type: str,
    tokenizer: Any,
) -> tuple[str, str | None]:
    """Build a generation prompt and optional reference completion from an eval row."""
    if schema_type == "PROMPT_COMPLETION":
        prompt = str(row.get("prompt", ""))
        completion = row.get("completion")
        reference = str(completion) if completion is not None else None
        return prompt, reference

    if schema_type == "CONVERSATIONAL":
        messages = row.get("messages")
        if not isinstance(messages, list) or not messages:
            raise ValueError("Conversational row missing messages")

        reference: str | None = None
        prompt_messages = list(messages)
        if prompt_messages and str(prompt_messages[-1].get("role", "")).lower() == "assistant":
            reference = str(prompt_messages[-1].get("content", ""))
            prompt_messages = prompt_messages[:-1]
        if not prompt_messages:
            raise ValueError("Conversational row has no prompt messages after stripping assistant")

        if hasattr(tokenizer, "apply_chat_template"):
            try:
                prompt = tokenizer.apply_chat_template(
                    prompt_messages,
                    tokenize=False,
                    add_generation_prompt=True,
                )
                return str(prompt), reference
            except Exception:  # noqa: BLE001
                pass

        parts: list[str] = []
        for message in prompt_messages:
            role = str(message.get("role", "user"))
            content = str(message.get("content", ""))
            parts.append(f"{role}: {content}")
        parts.append("assistant:")
        return "\n".join(parts), reference

    raise ValueError(f"Unsupported schema type: {schema_type}")
