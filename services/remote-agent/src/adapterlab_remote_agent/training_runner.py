from __future__ import annotations

import hashlib
import logging
import shutil
from pathlib import Path
from typing import Any

from adapterlab_worker.contracts import TrainingJobSpec
from adapterlab_worker.hardware import probe_hardware
from adapterlab_worker.training.artifacts import write_adapterlab_manifest
from adapterlab_worker.training.engine import TransformersPeftSftEngine

from adapterlab_remote_agent.client import AgentApiClient

logger = logging.getLogger(__name__)


def _sha256(path: Path) -> tuple[str, int]:
    digest = hashlib.sha256()
    size = 0
    with path.open("rb") as handle:
        while True:
            chunk = handle.read(1024 * 1024)
            if not chunk:
                break
            size += len(chunk)
            digest.update(chunk)
    return digest.hexdigest(), size


def run_training_job(
    client: AgentApiClient,
    *,
    job: dict[str, Any],
    data_dir: Path,
) -> None:
    spec = TrainingJobSpec.model_validate(job["payload"])
    job_id = str(job["id"])
    engine = TransformersPeftSftEngine()
    hardware = probe_hardware()

    client.update_training_run(
        spec.training_run_id,
        {"status": "PREPARING", "environment": {"hardware": hardware}, "started": True},
    )
    client.update_status(job_id, "PREPARING")
    client.append_event(job_id, "LOG", {"message": "Remote agent preparing training"})

    # Download dataset artifacts into the agent data dir mirroring storage keys.
    train_key = str(spec.dataset["trainStorageKey"])
    grant = client.create_grant(job_id=job_id, storage_key=train_key, direction="DOWNLOAD")
    train_path = data_dir / train_key
    client.download_grant(grant["transferUrl"], train_path)

    validation_key = spec.dataset.get("validationStorageKey")
    if validation_key:
        vgrant = client.create_grant(
            job_id=job_id, storage_key=str(validation_key), direction="DOWNLOAD"
        )
        client.download_grant(vgrant["transferUrl"], data_dir / str(validation_key))

    staging_root = data_dir / "staging" / "training" / spec.training_run_id
    if staging_root.exists():
        shutil.rmtree(staging_root, ignore_errors=True)
    staging_root.mkdir(parents=True, exist_ok=True)

    def cancel_check() -> bool:
        # Cooperative cancel would require a poll endpoint; v1 relies on lease expiry / stop agent.
        return False

    def on_progress(payload: dict[str, Any]) -> None:
        client.append_event(job_id, "PROGRESS", payload)

    def on_metric(name: str, value: float, step: int | None) -> None:
        client.append_metric(job_id, name, value, step=step)

    client.update_training_run(spec.training_run_id, {"status": "RUNNING"})
    client.update_status(job_id, "RUNNING")

    try:
        result = engine.run(
            spec=spec,
            data_dir=data_dir,
            output_dir=staging_root,
            cancel_check=cancel_check,
            on_progress=on_progress,
            on_metric=on_metric,
            resolved_quantization=None,
        )
    except Exception as exc:  # noqa: BLE001
        logger.exception("Remote training failed")
        message = str(exc)[:1000]
        client.update_training_run(
            spec.training_run_id,
            {
                "status": "FAILED",
                "failureCode": "TRAINING_EXCEPTION",
                "failureMessage": message,
                "finished": True,
            },
        )
        client.update_status(job_id, "FAILED", error_code="TRAINING_EXCEPTION", error_message=message)
        shutil.rmtree(staging_root, ignore_errors=True)
        return

    if result.cancelled:
        client.update_training_run(spec.training_run_id, {"status": "CANCELLED", "finished": True})
        client.update_status(job_id, "CANCELLED")
        shutil.rmtree(staging_root, ignore_errors=True)
        return

    client.update_status(job_id, "FINALIZING")
    client.update_training_run(spec.training_run_id, {"status": "FINALIZING"})

    write_adapterlab_manifest(
        result.adapter_dir,
        training_run_id=spec.training_run_id,
        base_model=spec.base_model,
        dataset=spec.dataset,
        config=spec.config.model_dump(by_alias=True),
        peft_config=result.peft_config,
        environment={"hardware": hardware},
    )

    # Upload adapter files under a staging root key, then ask API to register.
    staging_key = f"projects/{spec.project_id}/remote-staging/{spec.training_run_id}/adapter"
    artifact_files: list[dict[str, Any]] = []
    total_bytes = 0
    for path in sorted(result.adapter_dir.rglob("*")):
        if not path.is_file():
            continue
        relative = path.relative_to(result.adapter_dir).as_posix()
        checksum, size = _sha256(path)
        total_bytes += size
        remote_key = f"{staging_key}/{relative}"
        ugrant = client.create_grant(
            job_id=job_id,
            storage_key=remote_key,
            direction="UPLOAD",
            expected_checksum=checksum,
            max_bytes=size + 1024,
        )
        client.upload_grant(ugrant["transferUrl"], path)
        artifact_files.append(
            {
                "relativePath": relative,
                "checksumSha256": checksum,
                "sizeBytes": size,
            }
        )

    registered = client.register_adapter(
        {
            "jobId": job_id,
            "trainingRunId": spec.training_run_id,
            "adapterName": spec.config.adapter_name,
            "baseModelId": str(spec.base_model["id"]),
            "peftConfig": result.peft_config,
            "trainingManifest": {
                "trainingRunId": spec.training_run_id,
                "datasetVersionId": spec.dataset["datasetVersionId"],
                "datasetFingerprint": spec.dataset["contentFingerprint"],
                "baseModelId": spec.base_model["id"],
                "baseModelRevision": spec.base_model["revision"],
                "seed": spec.config.seed,
                "resolvedConfig": spec.config.model_dump(by_alias=True),
                "environment": {"hardware": hardware},
                "softwareVersions": {},
            },
            "artifactFiles": artifact_files,
            "totalBytes": total_bytes,
            "stagingRootKey": staging_key,
        }
    )
    client.append_event(job_id, "ARTIFACT_CREATED", registered)
    for key, value in result.metrics.items():
        client.append_metric(job_id, key, float(value))

    client.update_training_run(spec.training_run_id, {"status": "SUCCEEDED", "finished": True})
    client.update_status(job_id, "SUCCEEDED")
    client.append_event(job_id, "LOG", {"message": "Remote training succeeded"})
    shutil.rmtree(staging_root, ignore_errors=True)
