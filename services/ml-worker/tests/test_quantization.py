from __future__ import annotations

from adapterlab_worker.training.quantization import estimate_qlora_vram_mb, resolve_compute_dtype


def test_resolve_compute_dtype_falls_back_from_bf16() -> None:
    assert resolve_compute_dtype("bfloat16", cuda_bf16_supported=False) == "float16"
    assert resolve_compute_dtype("bfloat16", cuda_bf16_supported=True) == "bfloat16"
    assert resolve_compute_dtype(None, cuda_bf16_supported=True) == "bfloat16"


def test_estimate_qlora_vram_increases_with_seq_length() -> None:
    short = estimate_qlora_vram_mb(
        parameter_count=1_000_000_000,
        max_seq_length=256,
        batch_size=1,
        grad_accum=1,
    )
    long = estimate_qlora_vram_mb(
        parameter_count=1_000_000_000,
        max_seq_length=2048,
        batch_size=1,
        grad_accum=1,
    )
    assert long["estimatedTotalMb"] > short["estimatedTotalMb"]
