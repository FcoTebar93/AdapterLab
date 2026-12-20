from __future__ import annotations

import logging
from dataclasses import dataclass

import psycopg

from adapterlab_worker.adapters.postgres_stores import PostgresJobStore
from adapterlab_worker.application.execute_evaluation import ExecuteEvaluationJob
from adapterlab_worker.application.execute_training import ExecuteTrainingJob
from adapterlab_worker.persistence.jobs import TERMINAL_STATUSES
from adapterlab_worker.settings import WorkerSettings

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class DispatchResult:
    acknowledge: bool
    cancel_wakeup: bool = False
    supervised_deployment: tuple[str, str] | None = None


class ClaimAndDispatchJob:
    def __init__(
        self,
        training: ExecuteTrainingJob | None = None,
        evaluation: ExecuteEvaluationJob | None = None,
    ) -> None:
        self._training = training or ExecuteTrainingJob()
        self._evaluation = evaluation or ExecuteEvaluationJob()

    def execute(
        self,
        conn: psycopg.Connection,
        settings: WorkerSettings,
        *,
        job_id: str,
        worker_id: str,
        event_type: str,
    ) -> DispatchResult:
        jobs = PostgresJobStore(conn)
        job = jobs.fetch_job(job_id)
        if job is None:
            logger.warning("Job %s missing; acknowledging stream entry", job_id)
            return DispatchResult(acknowledge=True)

        if job.status in TERMINAL_STATUSES:
            logger.info("Job %s already terminal (%s); ack", job.id, job.status)
            return DispatchResult(acknowledge=True)

        if event_type == "JOB_CANCEL_REQUESTED":
            return DispatchResult(acknowledge=True, cancel_wakeup=True)

        if jobs.is_remote_agent_target(job.compute_target_id):
            logger.info(
                "Job %s is assigned to a remote agent; local worker acknowledging without claim",
                job.id,
            )
            return DispatchResult(acknowledge=True)

        claimed = jobs.claim_job(job.id, worker_id, settings.job_lease_seconds)
        if claimed is None:
            latest = jobs.fetch_job(job.id)
            if latest and latest.status in TERMINAL_STATUSES:
                return DispatchResult(acknowledge=True)
            logger.info("Job %s not claimable yet (active lease); leaving pending", job.id)
            return DispatchResult(acknowledge=False)

        if claimed.status == "CANCEL_REQUESTED" or claimed.cancel_requested_at is not None:
            jobs.update_job_status(claimed.id, "CANCELLED", worker_id=worker_id)
            return DispatchResult(acknowledge=True)

        try:
            if claimed.kind == "TRAINING":
                self._training.execute(
                    conn,
                    settings,
                    job_id=claimed.id,
                    worker_id=worker_id,
                    payload=claimed.payload_json,
                )
            elif claimed.kind == "EVALUATION":
                self._evaluation.execute(
                    conn,
                    settings,
                    job_id=claimed.id,
                    worker_id=worker_id,
                    payload=claimed.payload_json,
                )
            elif claimed.kind in {"DEPLOYMENT_START", "DEPLOYMENT_STOP"}:
                return DispatchResult(
                    acknowledge=True,
                    supervised_deployment=(claimed.id, claimed.kind),
                )
            else:
                jobs.update_job_status(
                    claimed.id,
                    "FAILED",
                    error_code="UNSUPPORTED_JOB_KIND",
                    error_message=f"No executor registered for job kind {claimed.kind}.",
                    worker_id=worker_id,
                )
            return DispatchResult(acknowledge=True)
        except Exception as exc:  # noqa: BLE001
            logger.exception("Job %s failed", claimed.id)
            jobs.update_job_status(
                claimed.id,
                "FAILED",
                error_code="WORKER_EXCEPTION",
                error_message=str(exc)[:1000],
                worker_id=worker_id,
            )
            return DispatchResult(acknowledge=True)
