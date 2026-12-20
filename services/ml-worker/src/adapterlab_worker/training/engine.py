from __future__ import annotations

import logging
import time
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from adapterlab_worker.contracts import TrainingJobSpec
from adapterlab_worker.training.dataset_adapter import build_text_dataset
from adapterlab_worker.training.quantization import (
    build_bnb_4bit_config,
    estimate_qlora_vram_mb,
    host_supports_qlora_os,
    probe_bitsandbytes,
    resolve_compute_dtype,
)

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class ValidationResult:
    ok: bool
    errors: list[str]
    warnings: list[str]
    error_code: str | None = None
    resolved_quantization: dict[str, Any] | None = None


@dataclass(frozen=True)
class TrainingResult:
    adapter_dir: Path
    peft_config: dict[str, Any]
    metrics: dict[str, float]
    cancelled: bool
    resolved_quantization: dict[str, Any] | None = None


CancelCheck = Callable[[], bool]
ProgressCallback = Callable[[dict[str, Any]], None]
MetricCallback = Callable[[str, float, int | None], None]


class TransformersPeftSftEngine:
    """Transformers + PEFT + TRL SFTTrainer (LoRA and optional QLoRA 4BIT_NF4)."""

    def validate(
        self,
        spec: TrainingJobSpec,
        *,
        cuda_available: bool,
        gpu_memory_mb: float | None = None,
        parameter_count: int | None = None,
    ) -> ValidationResult:
        errors: list[str] = []
        warnings: list[str] = []
        error_code: str | None = None
        resolved_quant: dict[str, Any] | None = None

        if spec.config.adapter.method != "LORA":
            errors.append("Only LoRA adapter method is supported")
            error_code = "UNSUPPORTED_ADAPTER"

        quant_mode = spec.config.quantization.mode
        if spec.config.quantization_mode != quant_mode:
            errors.append("config.quantizationMode and config.quantization.mode must match")
            error_code = error_code or "INVALID_QUANTIZATION"

        if quant_mode == "NONE":
            if not cuda_available:
                warnings.append(
                    "CUDA is not available; training will run on CPU and may be very slow. "
                    "Use QUICK preset / tiny models for smoke runs."
                )
            opt = spec.config.optimization
            if opt.max_seq_length > 2048 and not cuda_available:
                warnings.append("maxSeqLength > 2048 on CPU is likely to be extremely slow")
            return ValidationResult(
                ok=not errors,
                errors=errors,
                warnings=warnings,
                error_code=error_code,
                resolved_quantization={"mode": "NONE", "computeDtype": None, "doubleQuant": None},
            )

        if quant_mode != "4BIT_NF4":
            errors.append(f"Unsupported quantization mode: {quant_mode}")
            return ValidationResult(
                ok=False,
                errors=errors,
                warnings=warnings,
                error_code="UNSUPPORTED_QUANTIZATION",
            )

        os_ok, os_reason = host_supports_qlora_os()
        if not os_ok:
            errors.append(os_reason or "QLoRA unsupported on this OS")
            return ValidationResult(
                ok=False,
                errors=errors,
                warnings=warnings,
                error_code="QLORA_UNAVAILABLE",
            )

        if not cuda_available:
            errors.append(
                "QLoRA requires CUDA. This is a capability/preflight failure, not a training OOM. "
                "Use quantizationMode NONE for CPU LoRA, or attach an NVIDIA GPU "
                "with a CUDA PyTorch build."
            )
            return ValidationResult(
                ok=False,
                errors=errors,
                warnings=warnings,
                error_code="QLORA_UNAVAILABLE",
            )

        prefer_bf16 = False
        try:
            import torch

            prefer_bf16 = bool(torch.cuda.is_available() and torch.cuda.is_bf16_supported())
        except Exception:  # noqa: BLE001
            prefer_bf16 = False

        bnb = probe_bitsandbytes(prefer_bf16=prefer_bf16)
        if not bnb.available:
            errors.append(
                "bitsandbytes is not importable in the worker environment "
                f"({bnb.import_error}). Install a CUDA-compatible bitsandbytes build for QLoRA."
            )
            return ValidationResult(
                ok=False,
                errors=errors,
                warnings=warnings,
                error_code="QLORA_UNAVAILABLE",
            )

        compute_dtype = resolve_compute_dtype(
            spec.config.quantization.compute_dtype,
            cuda_bf16_supported=prefer_bf16,
        )
        double_quant = (
            True
            if spec.config.quantization.double_quant is None
            else bool(spec.config.quantization.double_quant)
        )
        resolved_quant = {
            "mode": "4BIT_NF4",
            "computeDtype": compute_dtype,
            "doubleQuant": double_quant,
            "bitsandbytesVersion": bnb.version,
        }

        opt = spec.config.optimization
        estimate = estimate_qlora_vram_mb(
            parameter_count=parameter_count,
            max_seq_length=opt.max_seq_length,
            batch_size=opt.per_device_train_batch_size,
            grad_accum=opt.gradient_accumulation_steps,
        )
        warnings.append(
            "QLoRA VRAM estimate "
            f"~{estimate['estimatedTotalMb']} MB "
            f"(weights {estimate['estimatedWeightsMb']} + "
            f"activations {estimate['estimatedActivationsMb']} + "
            f"overhead {estimate['estimatedOverheadMb']})."
        )
        if gpu_memory_mb is not None and estimate["estimatedTotalMb"] > gpu_memory_mb * 0.9:
            warnings.append(
                f"Estimated QLoRA footprint ({estimate['estimatedTotalMb']} MB) "
                "is close to or above "
                f"reported GPU memory ({gpu_memory_mb} MB). "
                "The run may still hit a training-time OOM."
            )

        return ValidationResult(
            ok=not errors,
            errors=errors,
            warnings=warnings,
            error_code=error_code,
            resolved_quantization=resolved_quant,
        )

    def run(
        self,
        *,
        spec: TrainingJobSpec,
        data_dir: Path,
        output_dir: Path,
        cancel_check: CancelCheck,
        on_progress: ProgressCallback,
        on_metric: MetricCallback,
        resolved_quantization: dict[str, Any] | None = None,
    ) -> TrainingResult:
        import torch
        from peft import LoraConfig, TaskType, get_peft_model, prepare_model_for_kbit_training
        from transformers import AutoModelForCausalLM, AutoTokenizer, TrainerCallback
        from trl import SFTConfig, SFTTrainer

        if cancel_check():
            return TrainingResult(
                adapter_dir=output_dir,
                peft_config={},
                metrics={},
                cancelled=True,
                resolved_quantization=resolved_quantization,
            )

        model_id = str(spec.base_model["modelId"])
        revision = str(spec.base_model["revision"])
        if bool(spec.base_model.get("trustRemoteCode", False)):
            raise RuntimeError("trust_remote_code=True is not allowed")

        train_path = data_dir / str(spec.dataset["trainStorageKey"])
        validation_key = spec.dataset.get("validationStorageKey")
        validation_path = data_dir / str(validation_key) if validation_key else None
        if not train_path.exists():
            raise FileNotFoundError(f"Train dataset artifact missing: {train_path}")

        on_progress({"phase": "load_tokenizer", "modelId": model_id, "revision": revision})
        tokenizer = AutoTokenizer.from_pretrained(
            model_id,
            revision=revision,
            trust_remote_code=False,
        )
        if tokenizer.pad_token is None:
            tokenizer.pad_token = tokenizer.eos_token

        schema_type = str(spec.dataset["schemaType"])
        train_ds, eval_ds = build_text_dataset(
            train_path=train_path,
            validation_path=validation_path,
            schema_type=schema_type,
            tokenizer=tokenizer,
        )

        if cancel_check():
            return TrainingResult(
                adapter_dir=output_dir,
                peft_config={},
                metrics={},
                cancelled=True,
                resolved_quantization=resolved_quantization,
            )

        quant_mode = (resolved_quantization or {}).get("mode") or spec.config.quantization.mode
        use_qlora = quant_mode == "4BIT_NF4"
        on_progress({"phase": "load_model", "modelId": model_id, "quantizationMode": quant_mode})

        model_kwargs: dict[str, Any] = {
            "revision": revision,
            "trust_remote_code": False,
        }

        if use_qlora:
            compute_dtype = str((resolved_quantization or {}).get("computeDtype") or "float16")
            double_quant = bool((resolved_quantization or {}).get("doubleQuant", True))
            model_kwargs["quantization_config"] = build_bnb_4bit_config(
                compute_dtype_name=compute_dtype,
                double_quant=double_quant,
            )
            model_kwargs["device_map"] = {"": 0}
        else:
            torch_dtype = torch.float32
            if torch.cuda.is_available():
                torch_dtype = torch.bfloat16 if torch.cuda.is_bf16_supported() else torch.float16
            model_kwargs["torch_dtype"] = torch_dtype

        try:
            model = AutoModelForCausalLM.from_pretrained(model_id, **model_kwargs)
        except torch.cuda.OutOfMemoryError as exc:
            raise RuntimeError(
                f"TRAINING_OOM: CUDA out of memory while loading model: {exc}"
            ) from exc

        if use_qlora:
            model = prepare_model_for_kbit_training(model)
        elif torch.cuda.is_available():
            model = model.to("cuda")

        lora = spec.config.adapter
        peft_config = LoraConfig(
            task_type=TaskType.CAUSAL_LM,
            r=lora.rank,
            lora_alpha=lora.alpha,
            lora_dropout=lora.dropout,
            target_modules=list(lora.target_modules),
            bias=lora.bias,
            modules_to_save=list(lora.modules_to_save) or None,
        )
        model = get_peft_model(model, peft_config)

        opt = spec.config.optimization
        output_dir.mkdir(parents=True, exist_ok=True)

        class AdapterLabCallback(TrainerCallback):
            def __init__(self) -> None:
                self._last_heartbeat = 0.0

            def on_step_end(self, args, state, control, **kwargs):  # noqa: ANN001, ANN003
                if cancel_check():
                    control.should_training_stop = True
                    on_progress({"phase": "cancel_requested", "step": state.global_step})
                    return control
                now = time.monotonic()
                if now - self._last_heartbeat >= 5:
                    self._last_heartbeat = now
                    on_progress(
                        {
                            "phase": "training",
                            "step": state.global_step,
                            "epoch": float(state.epoch or 0),
                        }
                    )
                return control

            def on_log(self, args, state, control, logs=None, **kwargs):  # noqa: ANN001, ANN003
                if not logs:
                    return control
                step = int(state.global_step) if state.global_step is not None else None
                for key in ("loss", "train_loss", "eval_loss", "learning_rate"):
                    if key in logs and isinstance(logs[key], (int, float)):
                        metric_name = "train_loss" if key in {"loss", "train_loss"} else key
                        on_metric(metric_name, float(logs[key]), step)
                return control

        import inspect

        eval_strategy = "steps" if eval_ds is not None and opt.eval_steps else "no"
        sft_kwargs: dict[str, Any] = {
            "output_dir": str(output_dir / "trainer"),
            "num_train_epochs": float(opt.epochs),
            "per_device_train_batch_size": opt.per_device_train_batch_size,
            "gradient_accumulation_steps": opt.gradient_accumulation_steps,
            "learning_rate": opt.learning_rate,
            "weight_decay": opt.weight_decay,
            "warmup_ratio": opt.warmup_ratio,
            "lr_scheduler_type": opt.lr_scheduler_type,
            "logging_steps": opt.logging_steps,
            "eval_strategy": eval_strategy,
            "eval_steps": opt.eval_steps or 50,
            "save_strategy": "no",
            "max_steps": opt.max_steps if opt.max_steps is not None else -1,
            "gradient_checkpointing": opt.gradient_checkpointing,
            "report_to": [],
            "seed": spec.config.seed,
            "dataset_text_field": "text",
            "packing": False,
        }
        sft_params = inspect.signature(SFTConfig.__init__).parameters
        if "max_length" in sft_params:
            sft_kwargs["max_length"] = opt.max_seq_length
        elif "max_seq_length" in sft_params:
            sft_kwargs["max_seq_length"] = opt.max_seq_length
        sft_args = SFTConfig(
            **{k: v for k, v in sft_kwargs.items() if k in sft_params or k == "output_dir"}
        )

        on_progress(
            {
                "phase": "train_start",
                "trainRows": len(train_ds),
                "quantizationMode": quant_mode,
            }
        )
        trainer_kwargs: dict[str, Any] = {
            "model": model,
            "args": sft_args,
            "train_dataset": train_ds,
            "eval_dataset": eval_ds,
            "callbacks": [AdapterLabCallback()],
        }
        trainer_params = inspect.signature(SFTTrainer.__init__).parameters
        if "processing_class" in trainer_params:
            trainer_kwargs["processing_class"] = tokenizer
        elif "tokenizer" in trainer_params:
            trainer_kwargs["tokenizer"] = tokenizer
        trainer = SFTTrainer(**trainer_kwargs)

        try:
            train_output = trainer.train()
        except torch.cuda.OutOfMemoryError as exc:
            raise RuntimeError(f"TRAINING_OOM: CUDA out of memory during training: {exc}") from exc

        cancelled = cancel_check()
        if cancelled:
            on_progress({"phase": "cancelled"})
            return TrainingResult(
                adapter_dir=output_dir,
                peft_config=peft_config.to_dict(),
                metrics={},
                cancelled=True,
                resolved_quantization=resolved_quantization,
            )

        on_progress({"phase": "save_adapter"})
        adapter_dir = output_dir / "adapter"
        adapter_dir.mkdir(parents=True, exist_ok=True)
        trainer.model.save_pretrained(str(adapter_dir))
        tokenizer.save_pretrained(str(adapter_dir))

        metrics: dict[str, float] = {}
        if hasattr(train_output, "training_loss") and train_output.training_loss is not None:
            metrics["final_train_loss"] = float(train_output.training_loss)
        if hasattr(train_output, "metrics") and isinstance(train_output.metrics, dict):
            for key, value in train_output.metrics.items():
                if isinstance(value, (int, float)):
                    metrics[str(key)] = float(value)

        return TrainingResult(
            adapter_dir=adapter_dir,
            peft_config=peft_config.to_dict(),
            metrics=metrics,
            cancelled=False,
            resolved_quantization=resolved_quantization,
        )
