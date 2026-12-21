from __future__ import annotations

import json
from pathlib import Path

import pytest
from adapterlab_worker.contracts import TrainingJobSpec
from adapterlab_worker.training.engine import TransformersPeftSftEngine

FIXTURE = (
    Path(__file__).resolve().parents[3]
    / "packages"
    / "contracts"
    / "fixtures"
    / "training-job-spec.v1.json"
)
QLORA_FIXTURE = (
    Path(__file__).resolve().parents[3]
    / "packages"
    / "contracts"
    / "fixtures"
    / "training-job-spec-qlora.v1.json"
)
SMOKE_DATASET = (
    Path(__file__).resolve().parents[3]
    / "fixtures"
    / "datasets"
    / "qwen25-0.5b-smoke.conversational.jsonl"
)


def _cuda_available() -> bool:
    try:
        import torch

        return bool(torch.cuda.is_available())
    except Exception:  # noqa: BLE001
        return False


pytestmark = pytest.mark.gpu


def _write_dataset(data_dir: Path, storage_key: str) -> None:
    dest = data_dir / storage_key
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text(SMOKE_DATASET.read_text(encoding="utf-8"), encoding="utf-8")


@pytest.mark.skipif(not _cuda_available(), reason="CUDA GPU smoke requires an NVIDIA device")
def test_lora_cuda_smoke(tmp_path: Path) -> None:
    payload = json.loads(FIXTURE.read_text(encoding="utf-8"))
    payload["baseModel"]["modelId"] = "HuggingFaceH4/tiny-random-LlamaForCausalLM"
    payload["baseModel"]["revision"] = "main"
    payload["config"]["optimization"]["maxSteps"] = 1
    payload["config"]["optimization"]["maxSeqLength"] = 64
    spec = TrainingJobSpec.model_validate(payload)
    _write_dataset(tmp_path, str(spec.dataset["trainStorageKey"]))

    engine = TransformersPeftSftEngine()
    validation = engine.validate(spec, cuda_available=True)
    assert validation.ok is True

    result = engine.run(
        spec=spec,
        data_dir=tmp_path,
        output_dir=tmp_path / "lora-out",
        cancel_check=lambda: False,
        on_progress=lambda _payload: None,
        on_metric=lambda _name, _value, _step: None,
        resolved_quantization=validation.resolved_quantization,
    )
    assert result.cancelled is False
    assert (result.adapter_dir / "adapter_config.json").exists()


@pytest.mark.skipif(not _cuda_available(), reason="CUDA GPU smoke requires an NVIDIA device")
def test_qlora_cuda_smoke(tmp_path: Path) -> None:
    payload = json.loads(QLORA_FIXTURE.read_text(encoding="utf-8"))
    payload["baseModel"]["revision"] = "main"
    payload["config"]["optimization"]["maxSteps"] = 1
    payload["config"]["optimization"]["maxSeqLength"] = 64
    spec = TrainingJobSpec.model_validate(payload)
    _write_dataset(tmp_path, str(spec.dataset["trainStorageKey"]))

    engine = TransformersPeftSftEngine()
    validation = engine.validate(
        spec,
        cuda_available=True,
        gpu_memory_mb=24_000,
        parameter_count=500_000_000,
    )
    if not validation.ok:
        pytest.skip(f"QLoRA preflight unavailable: {validation.error_code} {validation.errors}")

    result = engine.run(
        spec=spec,
        data_dir=tmp_path,
        output_dir=tmp_path / "qlora-out",
        cancel_check=lambda: False,
        on_progress=lambda _payload: None,
        on_metric=lambda _name, _value, _step: None,
        resolved_quantization=validation.resolved_quantization,
    )
    assert result.cancelled is False
    assert (result.adapter_dir / "adapter_config.json").exists()
