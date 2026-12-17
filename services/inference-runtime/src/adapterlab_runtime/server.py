from __future__ import annotations

import logging
import time
from typing import Any, Literal

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

logger = logging.getLogger(__name__)


class ChatMessage(BaseModel):
    role: Literal["system", "user", "assistant"]
    content: str = Field(min_length=1)


class ChatCompletionRequest(BaseModel):
    model: str = "adapterlab"
    messages: list[ChatMessage] = Field(min_length=1)
    max_tokens: int = Field(default=128, ge=1, le=4096)
    temperature: float = Field(default=0.7, ge=0, le=2)
    top_p: float = Field(default=0.9, ge=0, le=1)
    stream: bool = False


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
) -> None:
    import torch
    from peft import PeftModel
    from transformers import AutoModelForCausalLM, AutoTokenizer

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

    STATE.tokenizer = tokenizer
    STATE.model = model
    STATE.model_label = f"{base_model}+adapter"
    STATE.loaded = True
    STATE.load_error = None
    logger.info("Model ready")


def create_app(*, cors_origin: str = "http://127.0.0.1:5173") -> FastAPI:
    app = FastAPI(title="AdapterLab Inference Runtime", version="0.0.0")
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[cors_origin, "http://127.0.0.1:5173", "http://localhost:5173"],
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.get("/health")
    def health() -> dict[str, Any]:
        if STATE.load_error:
            return {
                "status": "error",
                "modelLoaded": False,
                "detail": STATE.load_error,
            }
        return {
            "status": "ok" if STATE.loaded else "starting",
            "modelLoaded": STATE.loaded,
            "detail": None if STATE.loaded else "Model still loading",
        }

    @app.post("/v1/chat/completions")
    def chat_completions(body: ChatCompletionRequest) -> dict[str, Any]:
        if body.stream:
            raise HTTPException(status_code=400, detail="stream=true is not supported in v1")
        if not STATE.loaded or STATE.model is None or STATE.tokenizer is None:
            raise HTTPException(status_code=503, detail="Model not loaded yet")

        import torch

        tokenizer = STATE.tokenizer
        model = STATE.model
        messages = [message.model_dump() for message in body.messages]

        if hasattr(tokenizer, "apply_chat_template"):
            try:
                prompt = tokenizer.apply_chat_template(
                    messages,
                    tokenize=False,
                    add_generation_prompt=True,
                )
            except Exception:  # noqa: BLE001
                prompt = "\n".join(f"{m['role']}: {m['content']}" for m in messages) + "\nassistant:"
        else:
            prompt = "\n".join(f"{m['role']}: {m['content']}" for m in messages) + "\nassistant:"

        device = next(model.parameters()).device
        inputs = tokenizer(prompt, return_tensors="pt")
        inputs = {key: value.to(device) for key, value in inputs.items()}
        prompt_len = int(inputs["input_ids"].shape[-1])

        gen_kwargs: dict[str, Any] = {
            "max_new_tokens": body.max_tokens,
            "pad_token_id": tokenizer.pad_token_id,
            "eos_token_id": tokenizer.eos_token_id,
        }
        if body.temperature <= 0:
            gen_kwargs["do_sample"] = False
        else:
            gen_kwargs["do_sample"] = True
            gen_kwargs["temperature"] = body.temperature
            gen_kwargs["top_p"] = body.top_p

        with torch.inference_mode():
            output_ids = model.generate(**inputs, **gen_kwargs)
        generated = output_ids[0, prompt_len:]
        text = tokenizer.decode(generated, skip_special_tokens=True)
        completion_tokens = int(generated.shape[-1])

        return {
            "id": f"chatcmpl-{int(time.time() * 1000)}",
            "object": "chat.completion",
            "created": int(time.time()),
            "model": body.model or STATE.model_label,
            "choices": [
                {
                    "index": 0,
                    "message": {"role": "assistant", "content": text},
                    "finish_reason": "stop",
                }
            ],
            "usage": {
                "prompt_tokens": prompt_len,
                "completion_tokens": completion_tokens,
                "total_tokens": prompt_len + completion_tokens,
            },
        }

    return app
