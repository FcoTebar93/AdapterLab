from __future__ import annotations

import logging
from typing import Any

logger = logging.getLogger(__name__)


class RuntimeState:
    def __init__(self) -> None:
        self.model: Any | None = None
        self.tokenizer: Any | None = None
        self.model_label: str = "adapterlab"
        self.loaded = False
        self.load_error: str | None = None


STATE = RuntimeState()


def load_model(
    *,
    base_model: str,
    revision: str,
    adapter_path: str,
    dtype: str = "auto",
    state: RuntimeState | None = None,
) -> None:
    import torch
    from peft import PeftModel
    from transformers import AutoModelForCausalLM, AutoTokenizer

    runtime_state = state or STATE

    if dtype == "float16":
        torch_dtype = torch.float16
    elif dtype == "bfloat16":
        torch_dtype = torch.bfloat16
    elif dtype == "float32":
        torch_dtype = torch.float32
    else:
        torch_dtype = torch.float32
        if torch.cuda.is_available():
            torch_dtype = torch.bfloat16 if torch.cuda.is_bf16_supported() else torch.float16

    logger.info("Loading tokenizer %s@%s", base_model, revision)
    tokenizer = AutoTokenizer.from_pretrained(
        base_model,
        revision=revision,
        trust_remote_code=False,
    )
    if tokenizer.pad_token is None:
        tokenizer.pad_token = tokenizer.eos_token

    logger.info("Loading base model %s@%s dtype=%s", base_model, revision, torch_dtype)
    model = AutoModelForCausalLM.from_pretrained(
        base_model,
        revision=revision,
        trust_remote_code=False,
        torch_dtype=torch_dtype,
    )
    if torch.cuda.is_available():
        model = model.to("cuda")

    logger.info("Loading PEFT adapter from %s", adapter_path)
    model = PeftModel.from_pretrained(model, adapter_path)
    model.eval()

    runtime_state.tokenizer = tokenizer
    runtime_state.model = model
    runtime_state.model_label = f"{base_model}+adapter"
    runtime_state.loaded = True
    runtime_state.load_error = None
    logger.info("Model ready")
