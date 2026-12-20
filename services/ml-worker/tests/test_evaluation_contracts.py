from __future__ import annotations

import json
from pathlib import Path

import pytest
from adapterlab_worker.contracts import EvaluationJobSpec
from pydantic import ValidationError

FIXTURE = (
    Path(__file__).resolve().parents[3]
    / "packages"
    / "contracts"
    / "fixtures"
    / "evaluation-job-spec.v1.json"
)


def test_evaluation_job_spec_fixture_parity() -> None:
    payload = json.loads(FIXTURE.read_text(encoding="utf-8"))
    spec = EvaluationJobSpec.model_validate(payload)
    assert spec.kind == "EVALUATION"
    assert spec.config.compatibility_mode is False
    assert spec.base_model["trustRemoteCode"] is False
    assert spec.output["reportKey"].endswith("report.jsonl")


def test_evaluation_job_spec_rejects_trust_remote_code() -> None:
    payload = json.loads(FIXTURE.read_text(encoding="utf-8"))
    payload["baseModel"]["trustRemoteCode"] = True
    with pytest.raises(ValidationError):
        EvaluationJobSpec.model_validate(payload)


def test_evaluation_job_spec_requires_report_key() -> None:
    payload = json.loads(FIXTURE.read_text(encoding="utf-8"))
    payload["output"] = {}
    with pytest.raises(ValidationError):
        EvaluationJobSpec.model_validate(payload)
