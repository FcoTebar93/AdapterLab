from __future__ import annotations

import json
from pathlib import Path

import pytest
from adapterlab_worker.contracts import TrainingJobSpec
from pydantic import ValidationError

FIXTURE = (
    Path(__file__).resolve().parents[3]
    / "packages"
    / "contracts"
    / "fixtures"
    / "training-job-spec.v1.json"
)


def test_training_job_spec_fixture_parity() -> None:
    payload = json.loads(FIXTURE.read_text(encoding="utf-8"))
    spec = TrainingJobSpec.model_validate(payload)
    assert spec.kind == "TRAINING"
    assert spec.config.preset == "QUICK"
    assert spec.base_model["trustRemoteCode"] is False
    assert spec.config.quantization.mode == "NONE"


def test_training_job_spec_rejects_trust_remote_code() -> None:
    payload = json.loads(FIXTURE.read_text(encoding="utf-8"))
    payload["baseModel"]["trustRemoteCode"] = True
    with pytest.raises(ValidationError):
        TrainingJobSpec.model_validate(payload)


def test_qlora_training_job_spec_fixture_parity() -> None:
    qlora_fixture = (
        Path(__file__).resolve().parents[3]
        / "packages"
        / "contracts"
        / "fixtures"
        / "training-job-spec-qlora.v1.json"
    )
    payload = json.loads(qlora_fixture.read_text(encoding="utf-8"))
    spec = TrainingJobSpec.model_validate(payload)
    assert spec.config.quantization.mode == "4BIT_NF4"
    assert spec.config.adapter_method == "LORA"
    assert spec.config.adapter.method == "LORA"
