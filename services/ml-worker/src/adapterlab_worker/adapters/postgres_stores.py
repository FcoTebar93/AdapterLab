from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import psycopg

from adapterlab_worker.domain.records import JobRecord
from adapterlab_worker.persistence import adapters as adapter_repo
from adapterlab_worker.persistence import evaluations as evaluation_repo
from adapterlab_worker.persistence import jobs as job_repo
from adapterlab_worker.persistence import training_runs as training_repo


class PostgresJobStore:
    def __init__(self, conn: psycopg.Connection) -> None:
        self._conn = conn

    def fetch_job(self, job_id: str) -> JobRecord | None:
        return job_repo.fetch_job(self._conn, job_id)

    def is_remote_agent_target(self, compute_target_id: str | None) -> bool:
        return job_repo.is_remote_agent_target(self._conn, compute_target_id)

    def claim_job(self, job_id: str, worker_id: str, lease_seconds: int) -> JobRecord | None:
        return job_repo.claim_job(self._conn, job_id, worker_id, lease_seconds)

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
    ) -> None:
        job_repo.update_job_status(
            self._conn,
            job_id,
            status,
            error_code=error_code,
            error_message=error_message,
            heartbeat=heartbeat,
            lease_seconds=lease_seconds,
            worker_id=worker_id,
        )

    def is_cancel_requested(self, job_id: str) -> bool:
        return job_repo.is_cancel_requested(self._conn, job_id)

    def heartbeat(self, job_id: str, worker_id: str, lease_seconds: int) -> None:
        job_repo.heartbeat(self._conn, job_id, worker_id, lease_seconds)

    def append_event(self, job_id: str, event_type: str, payload: dict[str, Any]) -> None:
        job_repo.append_event(self._conn, job_id, event_type, payload)

    def append_metric(
        self,
        job_id: str,
        metric_name: str,
        metric_value: float,
        step: int | None = None,
    ) -> None:
        job_repo.append_metric(self._conn, job_id, metric_name, metric_value, step=step)


class PostgresTrainingRunStore:
    def __init__(self, conn: psycopg.Connection) -> None:
        self._conn = conn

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
    ) -> None:
        training_repo.update_training_run(
            self._conn,
            training_run_id,
            status=status,
            environment=environment,
            failure_code=failure_code,
            failure_message=failure_message,
            started=started,
            finished=finished,
        )


class PostgresEvaluationStore:
    def __init__(self, conn: psycopg.Connection) -> None:
        self._conn = conn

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
    ) -> None:
        evaluation_repo.update_evaluation_run(
            self._conn,
            evaluation_run_id,
            status=status,
            summary=summary,
            report_artifact_id=report_artifact_id,
            failure_code=failure_code,
            failure_message=failure_message,
            started=started,
            finished=finished,
        )

    def register_evaluation_report(
        self,
        *,
        project_id: str,
        evaluation_run_id: str,
        storage_key: str,
        checksum_sha256: str,
        size_bytes: int,
        summary: dict[str, Any],
    ) -> dict[str, Any]:
        return evaluation_repo.register_evaluation_report(
            self._conn,
            project_id=project_id,
            evaluation_run_id=evaluation_run_id,
            storage_key=storage_key,
            checksum_sha256=checksum_sha256,
            size_bytes=size_bytes,
            summary=summary,
        )


class PostgresAdapterRegistry:
    def __init__(self, conn: psycopg.Connection) -> None:
        self._conn = conn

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
    ) -> dict[str, Any]:
        return adapter_repo.register_adapter_version(
            self._conn,
            project_id=project_id,
            training_run_id=training_run_id,
            adapter_name=adapter_name,
            base_model_id=base_model_id,
            peft_config=peft_config,
            training_manifest=training_manifest,
            artifact_files=artifact_files,
            total_bytes=total_bytes,
            staging_adapter_dir=staging_adapter_dir,
            data_dir=data_dir,
        )


@dataclass
class PostgresWorkerStores:
    jobs: PostgresJobStore
    training_runs: PostgresTrainingRunStore
    evaluations: PostgresEvaluationStore
    adapters: PostgresAdapterRegistry

    @classmethod
    def from_connection(cls, conn: psycopg.Connection) -> PostgresWorkerStores:
        return cls(
            jobs=PostgresJobStore(conn),
            training_runs=PostgresTrainingRunStore(conn),
            evaluations=PostgresEvaluationStore(conn),
            adapters=PostgresAdapterRegistry(conn),
        )
