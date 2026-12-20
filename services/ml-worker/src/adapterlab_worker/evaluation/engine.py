from __future__ import annotations

import logging
import time
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from adapterlab_worker.contracts import EvaluationJobSpec
from adapterlab_worker.evaluation.prompts import extract_prompt_and_reference
from adapterlab_worker.training.dataset_adapter import load_jsonl_rows

logger = logging.getLogger(__name__)

CancelCheck = Callable[[], bool]
ProgressCallback = Callable[[dict[str, Any]], None]


def shift_causal_lm_targets(logits: Any, input_ids: Any, prompt_len: int) -> tuple[Any, Any]:
    shift_logits = logits[:, prompt_len - 1 : -1, :].contiguous()
    shift_labels = input_ids[:, prompt_len:].contiguous()
    return shift_logits, shift_labels


@dataclass(frozen=True)
class EvaluationResult:
    rows: list[dict[str, Any]]
    cancelled: bool
    notes: list[str]


class EvaluationEngine:
    """Base vs base+adapter generation on identical prompts and settings."""

    def validate(
        self, spec: EvaluationJobSpec, *, data_dir: Path
    ) -> tuple[bool, str | None, str | None]:
        if bool(spec.base_model.get("trustRemoteCode", False)):
            return False, "trustRemoteCode must be false", "INVALID_SPEC"

        expected_revision = str(spec.adapter.get("expectedBaseRevision", ""))
        catalogue_revision = str(spec.base_model.get("revision", ""))
        if (
            not spec.config.compatibility_mode
            and expected_revision
            and catalogue_revision
            and expected_revision != catalogue_revision
        ):
            return (
                False,
                (
                    f"Base-model revision mismatch: adapter expects {expected_revision} "
                    f"but job base revision is {catalogue_revision}"
                ),
                "BASE_REVISION_MISMATCH",
            )

        expected_model_id = str(spec.adapter.get("expectedBaseModelId", ""))
        if expected_model_id and expected_model_id != str(spec.base_model.get("id", "")):
            if not spec.config.compatibility_mode:
                return (
                    False,
                    (
                        f"Base-model id mismatch: adapter expects {expected_model_id} "
                        f"but job base model id is {spec.base_model.get('id')}"
                    ),
                    "BASE_MODEL_MISMATCH",
                )

        eval_path = data_dir / str(spec.dataset["evalStorageKey"])
        if not eval_path.exists():
            return False, f"Evaluation dataset artifact missing: {eval_path}", "DATASET_MISSING"

        adapter_dir = data_dir / str(spec.adapter["rootStorageKey"])
        if not adapter_dir.exists():
            return False, f"Adapter artifact missing: {adapter_dir}", "ADAPTER_MISSING"

        return True, None, None

    def run(
        self,
        *,
        spec: EvaluationJobSpec,
        data_dir: Path,
        cancel_check: CancelCheck,
        on_progress: ProgressCallback,
    ) -> EvaluationResult:
        import torch
        from peft import PeftModel
        from transformers import AutoModelForCausalLM, AutoTokenizer

        notes: list[str] = []
        if cancel_check():
            return EvaluationResult(rows=[], cancelled=True, notes=notes)

        model_id = str(spec.base_model["modelId"])
        revision = str(spec.base_model["revision"])
        eval_path = data_dir / str(spec.dataset["evalStorageKey"])
        adapter_dir = data_dir / str(spec.adapter["rootStorageKey"])
        schema_type = str(spec.dataset["schemaType"])

        on_progress({"phase": "load_tokenizer", "modelId": model_id, "revision": revision})
        tokenizer = AutoTokenizer.from_pretrained(
            model_id,
            revision=revision,
            trust_remote_code=False,
        )
        if tokenizer.pad_token is None:
            tokenizer.pad_token = tokenizer.eos_token

        raw_rows = load_jsonl_rows(eval_path)
        max_samples = min(int(spec.config.max_samples), len(raw_rows))
        selected = raw_rows[:max_samples]
        prompts: list[tuple[str, str | None]] = [
            extract_prompt_and_reference(row, schema_type, tokenizer) for row in selected
        ]

        torch.manual_seed(int(spec.config.seed))
        if torch.cuda.is_available():
            torch.cuda.manual_seed_all(int(spec.config.seed))
            notes.append("CUDA available; generation may still be nondeterministic across runs.")
        else:
            notes.append("CUDA not available; evaluation ran on CPU.")

        torch_dtype = torch.float32
        if torch.cuda.is_available():
            torch_dtype = torch.bfloat16 if torch.cuda.is_bf16_supported() else torch.float16

        on_progress({"phase": "load_model", "modelId": model_id})
        model = AutoModelForCausalLM.from_pretrained(
            model_id,
            revision=revision,
            trust_remote_code=False,
            torch_dtype=torch_dtype,
        )
        if torch.cuda.is_available():
            model = model.to("cuda")
        model.eval()

        on_progress({"phase": "load_adapter", "adapterVersionId": spec.adapter["adapterVersionId"]})
        model = PeftModel.from_pretrained(model, str(adapter_dir))
        model.eval()

        gen_kwargs = self._generation_kwargs(spec, tokenizer)

        rows: list[dict[str, Any]] = []
        for index, (prompt, reference) in enumerate(prompts):
            if cancel_check():
                return EvaluationResult(rows=rows, cancelled=True, notes=notes)

            on_progress({"phase": "generate", "index": index, "total": len(prompts)})
            with model.disable_adapter():
                base_out, base_tokens, base_latency, base_loss = self._generate_one(
                    model,
                    tokenizer,
                    prompt,
                    reference=reference,
                    compute_loss=spec.config.compute_loss,
                    gen_kwargs=gen_kwargs,
                )
            adapter_out, adapter_tokens, adapter_latency, adapter_loss = self._generate_one(
                model,
                tokenizer,
                prompt,
                reference=reference,
                compute_loss=spec.config.compute_loss,
                gen_kwargs=gen_kwargs,
            )
            rows.append(
                {
                    "index": index,
                    "prompt": prompt,
                    "reference": reference,
                    "baseOutput": base_out,
                    "adapterOutput": adapter_out,
                    "baseTokenCount": base_tokens,
                    "adapterTokenCount": adapter_tokens,
                    "baseLatencyMs": base_latency,
                    "adapterLatencyMs": adapter_latency,
                    "baseLoss": base_loss,
                    "adapterLoss": adapter_loss,
                }
            )

        return EvaluationResult(rows=rows, cancelled=False, notes=notes)

    def _generation_kwargs(self, spec: EvaluationJobSpec, tokenizer: Any) -> dict[str, Any]:
        kwargs: dict[str, Any] = {
            "max_new_tokens": int(spec.config.max_new_tokens),
            "do_sample": bool(spec.config.do_sample),
            "pad_token_id": tokenizer.pad_token_id,
            "eos_token_id": tokenizer.eos_token_id,
        }
        if spec.config.do_sample:
            temperature = float(spec.config.temperature)
            kwargs["temperature"] = temperature if temperature > 0 else 1e-5
            kwargs["top_p"] = float(spec.config.top_p)
        return kwargs

    def _generate_one(
        self,
        model: Any,
        tokenizer: Any,
        prompt: str,
        *,
        reference: str | None,
        compute_loss: bool,
        gen_kwargs: dict[str, Any],
    ) -> tuple[str, int, float, float | None]:
        import torch

        device = next(model.parameters()).device
        inputs = tokenizer(prompt, return_tensors="pt")
        inputs = {key: value.to(device) for key, value in inputs.items()}

        started = time.perf_counter()
        with torch.inference_mode():
            output_ids = model.generate(**inputs, **gen_kwargs)
        latency_ms = (time.perf_counter() - started) * 1000.0

        prompt_len = int(inputs["input_ids"].shape[-1])
        generated = output_ids[0, prompt_len:]
        text = tokenizer.decode(generated, skip_special_tokens=True)
        token_count = int(generated.shape[-1])

        loss: float | None = None
        if compute_loss and reference:
            loss = self._teacher_forced_loss(model, tokenizer, prompt, reference, device)

        return text, token_count, latency_ms, loss

    def _teacher_forced_loss(
        self,
        model: Any,
        tokenizer: Any,
        prompt: str,
        reference: str,
        device: Any,
    ) -> float | None:
        import torch
        import torch.nn.functional as F

        full = prompt + reference
        encoded = tokenizer(full, return_tensors="pt")
        input_ids = encoded["input_ids"].to(device)
        prompt_ids = tokenizer(prompt, return_tensors="pt")["input_ids"]
        prompt_len = int(prompt_ids.shape[-1])
        if input_ids.shape[-1] <= prompt_len:
            return None

        with torch.inference_mode():
            outputs = model(input_ids=input_ids)
            logits = outputs.logits
            shift_logits, shift_labels = shift_causal_lm_targets(logits, input_ids, prompt_len)
            if shift_logits.shape[1] == 0 or shift_labels.shape[1] == 0:
                return None
            loss = F.cross_entropy(
                shift_logits.view(-1, shift_logits.size(-1)),
                shift_labels.view(-1),
                reduction="mean",
            )
            return float(loss.item())
