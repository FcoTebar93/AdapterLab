from __future__ import annotations

import logging
import platform
import shutil
import sys
from typing import Any

import psycopg

from adapterlab_worker.adapters.gpu_lock import FileGpuLock
from adapterlab_worker.adapters.postgres_stores import (
    PostgresAdapterRegistry,
    PostgresJobStore,
    PostgresTrainingRunStore,
)
from adapterlab_worker.contracts import TrainingJobSpec
from adapterlab_worker.domain.ports import GpuLock, TrainingEngine
from adapterlab_worker.gpu_lease import GpuLeaseError
from adapterlab_worker.hardware import probe_hardware
from adapterlab_worker.settings import WorkerSettings
from adapterlab_worker.training.artifacts import write_adapterlab_manifest
from adapterlab_worker.training.engine import TransformersPeftSftEngine
from adapterlab_worker.training.quantization import probe_bitsandbytes

logger = logging.getLogger(__name__)


def _package_version(name: str) -> str | None:
    try:
        from importlib.metadata import version

        return version(name)
    except Exception:  # noqa: BLE001
        return None


def _environment_snapshot() -> dict[str, Any]:
    hw = probe_hardware()
    devices = hw.get("cuda", {}).get("devices") or []
    gpu_name = devices[0].get("name") if devices else None
    gpu_memory_mb = devices[0].get("totalMemoryMb") if devices else None
    bnb = probe_bitsandbytes()
    return {
        "pythonVersion": sys.version.split()[0],
        "torchVersion": _package_version("torch"),
        "transformersVersion": _package_version("transformers"),
        "peftVersion": _package_version("peft"),
        "trlVersion": _package_version("trl"),
        "bitsandbytesVersion": bnb.version,
        "cudaAvailable": bool(hw.get("cuda", {}).get("available")),
        "gpuName": gpu_name,
        "gpuMemoryMb": gpu_memory_mb,
        "workerVersion": _package_version("adapterlab-worker") or "0.0.0",
        "os": platform.platform(),
        "hardware": hw,
    }


def _classify_training_error(exc: Exception) -> tuple[str, str]:
    message = str(exc)[:1000]
    if message.startswith("TRAINING_OOM:") or "out of memory" in message.lower():
        return "TRAINING_OOM", message.removeprefix("TRAINING_OOM:").strip() or message
    return "TRAINING_EXCEPTION", message


def execute_training_job(
    conn: psycopg.Connection,
    settings: WorkerSettings,
    *,
    job_id: str,
    worker_id: str,
    payload: dict[str, Any],
    engine: TrainingEngine | None = None,
    gpu_lock: GpuLock | None = None,
) -> None:
    spec = TrainingJobSpec.model_validate(payload)
    engine = engine or TransformersPeftSftEngine()
    gpu_lock = gpu_lock or FileGpuLock()
    jobs = PostgresJobStore(conn)
    training_runs = PostgresTrainingRunStore(conn)
    adapters = PostgresAdapterRegistry(conn)
    environment = _environment_snapshot()

    training_runs.update_training_run(
        spec.training_run_id,
        status="PREPARING",
        environment=environment,
        started=True,
    )
    jobs.update_job_status(job_id, "PREPARING", worker_id=worker_id, heartbeat=True)
    jobs.append_event(
        job_id,
        "LOG",
        {"message": "Training preflight started", "environment": environment},
    )

    gpu_memory = environment.get("gpuMemoryMb")
    gpu_memory_mb = float(gpu_memory) if isinstance(gpu_memory, (int, float)) else None
    validation = engine.validate(
        spec,
        cuda_available=bool(environment["cudaAvailable"]),
        gpu_memory_mb=gpu_memory_mb,
        parameter_count=None,
    )
    for warning in validation.warnings:
        jobs.append_event(job_id, "WARNING", {"message": warning})
    if not validation.ok:
        message = "; ".join(validation.errors)
        failure_code = validation.error_code or "PREFLIGHT_FAILED"
        training_runs.update_training_run(
            spec.training_run_id,
            status="FAILED",
            failure_code=failure_code,
            failure_message=message,
            finished=True,
        )
        jobs.update_job_status(
            job_id,
            "FAILED",
            error_code=failure_code,
            error_message=message,
            worker_id=worker_id,
        )
        return

    resolved_quant = validation.resolved_quantization or {
        "mode": spec.config.quantization.mode,
        "computeDtype": spec.config.quantization.compute_dtype,
        "doubleQuant": spec.config.quantization.double_quant,
    }
    environment = {
        **environment,
        "quantization": resolved_quant,
    }
    training_runs.update_training_run(
        spec.training_run_id, status="PREPARING", environment=environment
    )

    if jobs.is_cancel_requested(job_id):
        training_runs.update_training_run(spec.training_run_id, status="CANCELLED", finished=True)
        jobs.update_job_status(job_id, "CANCELLED", worker_id=worker_id)
        return

    try:
        gpu_lock.acquire(settings.data_dir, "TRAINING", spec.training_run_id)
    except GpuLeaseError as exc:
        message = str(exc)
        training_runs.update_training_run(
            spec.training_run_id,
            status="FAILED",
            failure_code="GPU_LEASE_HELD",
            failure_message=message,
            finished=True,
        )
        jobs.update_job_status(
            job_id,
            "FAILED",
            error_code="GPU_LEASE_HELD",
            error_message=message,
            worker_id=worker_id,
        )
        return

    staging_root = settings.data_dir / "staging" / "training" / spec.training_run_id
    if staging_root.exists():
        shutil.rmtree(staging_root, ignore_errors=True)
    staging_root.mkdir(parents=True, exist_ok=True)

    def cancel_check() -> bool:
        jobs.heartbeat(job_id, worker_id, settings.job_lease_seconds)
        return jobs.is_cancel_requested(job_id)

    def on_progress(payload_event: dict[str, Any]) -> None:
        jobs.heartbeat(job_id, worker_id, settings.job_lease_seconds)
        jobs.append_event(job_id, "PROGRESS", payload_event)

    def on_metric(name: str, value: float, step: int | None) -> None:
        jobs.append_metric(job_id, name, value, step=step)

    training_runs.update_training_run(spec.training_run_id, status="RUNNING")
    jobs.update_job_status(job_id, "RUNNING", worker_id=worker_id, heartbeat=True)

    try:
        result = engine.run(
            spec=spec,
            data_dir=settings.data_dir,
            output_dir=staging_root,
            cancel_check=cancel_check,
            on_progress=on_progress,
            on_metric=on_metric,
            resolved_quantization=resolved_quant,
        )
    except Exception as exc:  # noqa: BLE001
        logger.exception("Training job %s failed", job_id)
        error_code, message = _classify_training_error(exc)
        training_runs.update_training_run(
            spec.training_run_id,
            status="FAILED",
            failure_code=error_code,
            failure_message=message,
            finished=True,
        )
        jobs.update_job_status(
            job_id,
            "FAILED",
            error_code=error_code,
            error_message=message,
            worker_id=worker_id,
        )
        shutil.rmtree(staging_root, ignore_errors=True)
        try:
            gpu_lock.release(settings.data_dir, "TRAINING", spec.training_run_id)
        except GpuLeaseError:
            logger.warning("Failed to release GPU lease after training error", exc_info=True)
        return

    if result.cancelled or jobs.is_cancel_requested(job_id):
        training_runs.update_training_run(spec.training_run_id, status="CANCELLED", finished=True)
        jobs.update_job_status(job_id, "CANCELLED", worker_id=worker_id)
        shutil.rmtree(staging_root, ignore_errors=True)
        try:
            gpu_lock.release(settings.data_dir, "TRAINING", spec.training_run_id)
        except GpuLeaseError:
            logger.warning("Failed to release GPU lease after cancel", exc_info=True)
        return

    jobs.update_job_status(job_id, "FINALIZING", worker_id=worker_id, heartbeat=True)
    training_runs.update_training_run(
        spec.training_run_id, status="FINALIZING", environment=environment
    )
    jobs.append_event(job_id, "LOG", {"message": "Finalizing adapter artifacts"})

    try:
        manifest = write_adapterlab_manifest(
            result.adapter_dir,
            training_run_id=spec.training_run_id,
            base_model=spec.base_model,
            dataset=spec.dataset,
            config=spec.config.model_dump(by_alias=True),
            peft_config=result.peft_config,
            environment=environment,
        )

        adapter_version = adapters.register_adapter_version(
            project_id=spec.project_id,
            training_run_id=spec.training_run_id,
            adapter_name=spec.config.adapter_name,
            base_model_id=str(spec.base_model["id"]),
            peft_config=result.peft_config,
            training_manifest={
                "trainingRunId": spec.training_run_id,
                "datasetVersionId": spec.dataset["datasetVersionId"],
                "datasetFingerprint": spec.dataset["contentFingerprint"],
                "baseModelId": spec.base_model["id"],
                "baseModelRevision": spec.base_model["revision"],
                "seed": spec.config.seed,
                "resolvedConfig": spec.config.model_dump(by_alias=True),
                "quantization": resolved_quant,
                "environment": environment,
                "softwareVersions": {
                    "python": environment.get("pythonVersion"),
                    "torch": environment.get("torchVersion"),
                    "transformers": environment.get("transformersVersion"),
                    "peft": environment.get("peftVersion"),
                    "trl": environment.get("trlVersion"),
                    "bitsandbytes": environment.get("bitsandbytesVersion"),
                },
            },
            artifact_files=manifest["files"],
            total_bytes=int(manifest["totalBytes"]),
            staging_adapter_dir=result.adapter_dir,
            data_dir=settings.data_dir,
        )

        jobs.append_event(
            job_id,
            "ARTIFACT_CREATED",
            {
                "adapterId": adapter_version["adapter_id"],
                "adapterVersionId": adapter_version["adapter_version_id"],
                "versionNumber": adapter_version["version_number"],
                "totalBytes": adapter_version["total_bytes"],
                "quantization": resolved_quant,
            },
        )

        for key, value in result.metrics.items():
            jobs.append_metric(job_id, key, float(value), step=None)

        training_runs.update_training_run(spec.training_run_id, status="SUCCEEDED", finished=True)
        jobs.update_job_status(job_id, "SUCCEEDED", worker_id=worker_id)
        jobs.append_event(job_id, "LOG", {"message": "Training succeeded"})
    finally:
        shutil.rmtree(staging_root, ignore_errors=True)
        try:
            gpu_lock.release(settings.data_dir, "TRAINING", spec.training_run_id)
        except GpuLeaseError:
            logger.warning("Failed to release GPU lease after training", exc_info=True)
