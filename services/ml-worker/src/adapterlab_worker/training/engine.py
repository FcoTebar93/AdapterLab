from __future__ import annotations

import logging
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable

from adapterlab_worker.contracts import TrainingJobSpec
from adapterlab_worker.training.dataset_adapter import build_text_dataset

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class ValidationResult:
    ok: bool
    errors: list[str]
    warnings: list[str]


@dataclass(frozen=True)
class TrainingResult:
    adapter_dir: Path
    peft_config: dict[str, Any]
    metrics: dict[str, float]
    cancelled: bool


CancelCheck = Callable[[], bool]
ProgressCallback = Callable[[dict[str, Any]], None]
MetricCallback = Callable[[str, float, int | None], None]


class TransformersPeftSftEngine:
    """Real Transformers + PEFT + TRL SFTTrainer engine (LoRA, quantization NONE)."""

    def validate(self, spec: TrainingJobSpec, *, cuda_available: bool) -> ValidationResult:
        errors: list[str] = []
        warnings: list[str] = []

        if spec.config.quantization_mode != "NONE" or spec.config.quantization.mode != "NONE":
            errors.append("Phase 4 supports quantization mode NONE only (QLoRA arrives in Phase 5)")

        if spec.config.adapter.method != "LORA":
            errors.append("Only LoRA adapter method is supported")

        if not cuda_available:
            warnings.append(
                "CUDA is not available; training will run on CPU and may be very slow. "
                "Use QUICK preset / tiny models for smoke runs."
            )

        opt = spec.config.optimization
        if opt.max_seq_length > 2048 and not cuda_available:
            warnings.append("maxSeqLength > 2048 on CPU is likely to be extremely slow")

        return ValidationResult(ok=not errors, errors=errors, warnings=warnings)

    def run(
        self,
        *,
        spec: TrainingJobSpec,
        data_dir: Path,
        output_dir: Path,
        cancel_check: CancelCheck,
        on_progress: ProgressCallback,
        on_metric: MetricCallback,
    ) -> TrainingResult:
        import torch
        from peft import LoraConfig, TaskType, get_peft_model
        from transformers import AutoModelForCausalLM, AutoTokenizer, TrainerCallback
        from trl import SFTConfig, SFTTrainer

        if cancel_check():
            return TrainingResult(
                adapter_dir=output_dir,
                peft_config={},
                metrics={},
                cancelled=True,
            )

        model_id = str(spec.base_model["modelId"])
        revision = str(spec.base_model["revision"])
        trust_remote_code = bool(spec.base_model.get("trustRemoteCode", False))
        if trust_remote_code:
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
            return TrainingResult(adapter_dir=output_dir, peft_config={}, metrics={}, cancelled=True)

        on_progress({"phase": "load_model", "modelId": model_id})
        torch_dtype = torch.float32
        device_map = None
        if torch.cuda.is_available():
            torch_dtype = torch.bfloat16 if torch.cuda.is_bf16_supported() else torch.float16

        model = AutoModelForCausalLM.from_pretrained(
            model_id,
            revision=revision,
            trust_remote_code=False,
            torch_dtype=torch_dtype,
            device_map=device_map,
        )
        if torch.cuda.is_available():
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
        sft_args = SFTConfig(**{k: v for k, v in sft_kwargs.items() if k in sft_params or k == "output_dir"})

        on_progress({"phase": "train_start", "trainRows": len(train_ds)})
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

        train_output = trainer.train()
        cancelled = cancel_check()
        if cancelled:
            on_progress({"phase": "cancelled"})
            return TrainingResult(
                adapter_dir=output_dir,
                peft_config=peft_config.to_dict(),
                metrics={},
                cancelled=True,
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
        )
