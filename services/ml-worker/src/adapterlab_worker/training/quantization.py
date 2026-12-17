from __future__ import annotations

import platform
from dataclasses import dataclass
from typing import Any, Literal


@dataclass(frozen=True)
class BitsAndBytesProbe:
    available: bool
    version: str | None
    import_error: str | None
    preferred_compute_dtype: Literal["bfloat16", "float16"]


def probe_bitsandbytes(*, prefer_bf16: bool = False) -> BitsAndBytesProbe:
    try:
        import bitsandbytes  # noqa: F401
        from importlib.metadata import version

        return BitsAndBytesProbe(
            available=True,
            version=version("bitsandbytes"),
            import_error=None,
            preferred_compute_dtype="bfloat16" if prefer_bf16 else "float16",
        )
    except Exception as exc:  # noqa: BLE001
        return BitsAndBytesProbe(
            available=False,
            version=None,
            import_error=str(exc),
            preferred_compute_dtype="float16",
        )


def resolve_compute_dtype(requested: str | None, *, cuda_bf16_supported: bool) -> str:
    if requested in {"bfloat16", "bf16"}:
        return "bfloat16" if cuda_bf16_supported else "float16"
    if requested in {"float16", "fp16", "half"}:
        return "float16"
    return "bfloat16" if cuda_bf16_supported else "float16"


def build_bnb_4bit_config(
    *,
    compute_dtype_name: str,
    double_quant: bool,
) -> Any:
    import torch
    from transformers import BitsAndBytesConfig

    dtype = torch.bfloat16 if compute_dtype_name == "bfloat16" else torch.float16
    return BitsAndBytesConfig(
        load_in_4bit=True,
        bnb_4bit_quant_type="nf4",
        bnb_4bit_use_double_quant=double_quant,
        bnb_4bit_compute_dtype=dtype,
    )


def estimate_qlora_vram_mb(
    *,
    parameter_count: int | None,
    max_seq_length: int,
    batch_size: int,
    grad_accum: int,
) -> dict[str, float]:
    """
    Rough heuristic for preflight warnings — not a guarantee.
    4-bit weights ≈ 0.5 bytes/param; activations/optimizer dominate for longer sequences.
    """
    params = float(parameter_count or 1_000_000_000)
    weights_mb = (params * 0.5) / (1024 * 1024)
    # Activation/optimizer headroom scales with context and micro-batch.
    activation_mb = (max_seq_length / 512.0) * batch_size * 512.0
    overhead_mb = 768.0 + (grad_accum * 64.0)
    total = weights_mb + activation_mb + overhead_mb
    return {
        "estimatedWeightsMb": round(weights_mb, 1),
        "estimatedActivationsMb": round(activation_mb, 1),
        "estimatedOverheadMb": round(overhead_mb, 1),
        "estimatedTotalMb": round(total, 1),
    }


def host_supports_qlora_os() -> tuple[bool, str | None]:
    system = platform.system().lower()
    if system == "darwin":
        return False, "QLoRA (bitsandbytes) is not supported on macOS in AdapterLab v1."
    # Windows + Linux: allow attempt when CUDA + bnb are present; Windows may still fail at import.
    return True, None
