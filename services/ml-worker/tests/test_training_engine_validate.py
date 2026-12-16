from __future__ import annotations

import json
from pathlib import Path

from adapterlab_worker.contracts import TrainingJobSpec
from adapterlab_worker.training.engine import TransformersPeftSftEngine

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


def test_engine_validate_rejects_qlora() -> None:
    payload = json.loads(FIXTURE.read_text(encoding="utf-8"))
    payload["config"]["quantizationMode"] = "4BIT_NF4"
    payload["config"]["quantization"]["mode"] = "4BIT_NF4"
    spec = TrainingJobSpec.model_validate(payload)
    result = TransformersPeftSftEngine().validate(spec, cuda_available=True)
    assert result.ok is False
    assert any("Phase 4" in error for error in result.errors)
