from __future__ import annotations

from collections.abc import Callable
from pathlib import Path
from typing import Any, Protocol

from adapterlab_worker.contracts import EvaluationJobSpec, TrainingJobSpec
from adapterlab_worker.domain.records import JobRecord


class JobStore(Protocol):
    def fetch_job(self, job_id: str) -> JobRecord | None: ...

    def is_remote_agent_target(self, compute_target_id: str | None) -> bool: ...

    def claim_job(self, job_id: str, worker_id: str, lease_seconds: int) -> JobRecord | None: ...

    def update_job_status(
        self,
        job_id: str,
        status: str,
        *,
        error_code: str | None = None,
        error_message: str | None = None,
        heartbeat: bool = False,
        lease_seconds: int = 30,
        worker_id: str | None = None,
    ) -> None: ...

    def is_cancel_requested(self, job_id: str) -> bool: ...

    def heartbeat(self, job_id: str, worker_id: str, lease_seconds: int) -> None: ...

    def append_event(self, job_id: str, event_type: str, payload: dict[str, Any]) -> None: ...

    def append_metric(
        self,
        job_id: str,
        metric_name: str,
        metric_value: float,
        step: int | None = None,
    ) -> None: ...


class EventSink(Protocol):
    def append_event(self, job_id: str, event_type: str, payload: dict[str, Any]) -> None: ...

    def append_metric(
        self,
        job_id: str,
        metric_name: str,
        metric_value: float,
        step: int | None = None,
    ) -> None: ...


class TrainingRunStore(Protocol):
    def update_training_run(
        self,
        training_run_id: str,
        *,
        status: str,
        environment: dict[str, Any] | None = None,
        failure_code: str | None = None,
        failure_message: str | None = None,
        started: bool = False,
        finished: bool = False,
    ) -> None: ...


class EvaluationStore(Protocol):
    def update_evaluation_run(
        self,
        evaluation_run_id: str,
        *,
        status: str,
        summary: dict[str, Any] | None = None,
        report_artifact_id: str | None = None,
        failure_code: str | None = None,
        failure_message: str | None = None,
        started: bool = False,
        finished: bool = False,
    ) -> None: ...

    def register_evaluation_report(
        self,
        *,
        project_id: str,
        evaluation_run_id: str,
        storage_key: str,
        checksum_sha256: str,
        size_bytes: int,
        summary: dict[str, Any],
    ) -> dict[str, Any]: ...


class AdapterRegistry(Protocol):
    def register_adapter_version(
        self,
        *,
        project_id: str,
        training_run_id: str,
        adapter_name: str,
        base_model_id: str,
        peft_config: dict[str, Any],
        training_manifest: dict[str, Any],
        artifact_files: list[dict[str, Any]],
        total_bytes: int,
        staging_adapter_dir: Any,
        data_dir: Any,
    ) -> dict[str, Any]: ...


class ArtifactStore(Protocol):
    def copy_file(self, source: Path, storage_key: str) -> Path: ...

    def resolve(self, storage_key: str) -> Path: ...


class GpuLock(Protocol):
    def acquire(self, data_dir: Path, owner_type: str, owner_id: str) -> None: ...

    def release(self, data_dir: Path, owner_type: str, owner_id: str) -> None: ...


class TrainingEngine(Protocol):
    def validate(
        self,
        spec: TrainingJobSpec,
        *,
        cuda_available: bool,
        gpu_memory_mb: float | None = None,
        parameter_count: int | None = None,
    ) -> Any: ...

    def run(
        self,
        spec: TrainingJobSpec,
        data_dir: Path,
        output_dir: Path,
        cancel_check: Callable[[], bool],
        on_progress: Callable[[dict[str, Any]], None],
        on_metric: Callable[[str, float, int | None], None],
        resolved_quantization: dict[str, Any] | None = None,
    ) -> Any: ...


class WorkerStores(Protocol):
    jobs: JobStore
    training_runs: TrainingRunStore
    evaluations: EvaluationStore
    adapters: AdapterRegistry


class EvaluationEnginePort(Protocol):
    def validate(
        self, spec: EvaluationJobSpec, *, data_dir: Path
    ) -> tuple[bool, str | None, str | None]: ...

    def run(
        self,
        *,
        spec: EvaluationJobSpec,
        data_dir: Path,
        cancel_check: Callable[[], bool],
        on_progress: Callable[[dict[str, Any]], None],
    ) -> Any: ...
