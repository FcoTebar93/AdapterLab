from __future__ import annotations

import json
from pathlib import Path
from unittest.mock import patch

from adapterlab_worker.contracts import TrainingJobSpec
from adapterlab_worker.training.engine import TransformersPeftSftEngine
from adapterlab_worker.training.quantization import BitsAndBytesProbe

FIXTURE = (
    Path(__file__).resolve().parents[3]
    / "packages"
    / "contracts"
    / "fixtures"
    / "training-job-spec.v1.json"
)


def test_engine_validate_accepts_lora_none() -> None:
    spec = TrainingJobSpec.model_validate(json.loads(FIXTURE.read_text(encoding="utf-8")))
    result = TransformersPeftSftEngine().validate(spec, cuda_available=False)
    assert result.ok is True
    assert any("CUDA" in warning for warning in result.warnings)
    assert result.resolved_quantization is not None
    assert result.resolved_quantization["mode"] == "NONE"


def test_engine_validate_qlora_requires_cuda() -> None:
    payload = json.loads(FIXTURE.read_text(encoding="utf-8"))
    payload["config"]["quantizationMode"] = "4BIT_NF4"
    payload["config"]["quantization"] = {
        "mode": "4BIT_NF4",
        "computeDtype": "float16",
        "doubleQuant": True,
    }
    spec = TrainingJobSpec.model_validate(payload)
    result = TransformersPeftSftEngine().validate(spec, cuda_available=False)
    assert result.ok is False
    assert result.error_code == "QLORA_UNAVAILABLE"
    assert any("CUDA" in error for error in result.errors)


def test_engine_validate_qlora_cuda_with_bnb_mocked() -> None:
    payload = json.loads(FIXTURE.read_text(encoding="utf-8"))
    payload["config"]["quantizationMode"] = "4BIT_NF4"
    payload["config"]["quantization"] = {
        "mode": "4BIT_NF4",
        "computeDtype": "float16",
        "doubleQuant": True,
    }
    spec = TrainingJobSpec.model_validate(payload)
    fake = BitsAndBytesProbe(
        available=True,
        version="0.51.0",
        import_error=None,
        preferred_compute_dtype="float16",
    )
    with patch("adapterlab_worker.training.engine.probe_bitsandbytes", return_value=fake):
        result = TransformersPeftSftEngine().validate(
            spec,
            cuda_available=True,
            gpu_memory_mb=8192,
            parameter_count=500_000_000,
        )
    assert result.ok is True
    assert result.resolved_quantization is not None
    assert result.resolved_quantization["mode"] == "4BIT_NF4"
    assert result.resolved_quantization["bitsandbytesVersion"] == "0.51.0"
    assert any("VRAM estimate" in warning for warning in result.warnings)


def test_engine_validate_qlora_bnb_missing() -> None:
    payload = json.loads(FIXTURE.read_text(encoding="utf-8"))
    payload["config"]["quantizationMode"] = "4BIT_NF4"
    payload["config"]["quantization"] = {
        "mode": "4BIT_NF4",
        "computeDtype": "float16",
        "doubleQuant": True,
    }
    spec = TrainingJobSpec.model_validate(payload)
    fake = BitsAndBytesProbe(
        available=False,
        version=None,
        import_error="simulated import failure",
        preferred_compute_dtype="float16",
    )
    with patch("adapterlab_worker.training.engine.probe_bitsandbytes", return_value=fake):
        result = TransformersPeftSftEngine().validate(spec, cuda_available=True)
    assert result.ok is False
    assert result.error_code == "QLORA_UNAVAILABLE"
    assert any("bitsandbytes" in error for error in result.errors)
