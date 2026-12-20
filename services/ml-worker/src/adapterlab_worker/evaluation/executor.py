from __future__ import annotations

import hashlib
import logging
import shutil
from typing import Any

import psycopg

from adapterlab_worker.adapters.filesystem_artifacts import LocalFilesystemArtifactStore
from adapterlab_worker.adapters.postgres_stores import PostgresEvaluationStore, PostgresJobStore
from adapterlab_worker.contracts import EvaluationJobSpec
from adapterlab_worker.domain.ports import ArtifactStore, EvaluationEnginePort
from adapterlab_worker.evaluation.engine import EvaluationEngine
from adapterlab_worker.evaluation.report import build_summary, write_report_jsonl
from adapterlab_worker.settings import WorkerSettings

logger = logging.getLogger(__name__)


def execute_evaluation_job(
    conn: psycopg.Connection,
    settings: WorkerSettings,
    *,
    job_id: str,
    worker_id: str,
    payload: dict[str, Any],
    engine: EvaluationEnginePort | None = None,
    artifacts: ArtifactStore | None = None,
) -> None:
    spec = EvaluationJobSpec.model_validate(payload)
    engine = engine or EvaluationEngine()
    artifacts = artifacts or LocalFilesystemArtifactStore(settings.data_dir)
    jobs = PostgresJobStore(conn)
    evaluations = PostgresEvaluationStore(conn)

    evaluations.update_evaluation_run(spec.evaluation_run_id, status="PREPARING", started=True)
    jobs.update_job_status(job_id, "PREPARING", worker_id=worker_id, heartbeat=True)
    jobs.append_event(job_id, "LOG", {"message": "Evaluation preflight started"})

    ok, message, error_code = engine.validate(spec, data_dir=settings.data_dir)
    if not ok:
        failure_code = error_code or "PREFLIGHT_FAILED"
        failure_message = message or "Evaluation preflight failed"
        evaluations.update_evaluation_run(
            spec.evaluation_run_id,
            status="FAILED",
            failure_code=failure_code,
            failure_message=failure_message,
            finished=True,
        )
        jobs.update_job_status(
            job_id,
            "FAILED",
            error_code=failure_code,
            error_message=failure_message,
            worker_id=worker_id,
        )
        return

    if jobs.is_cancel_requested(job_id):
        evaluations.update_evaluation_run(spec.evaluation_run_id, status="CANCELLED", finished=True)
        jobs.update_job_status(job_id, "CANCELLED", worker_id=worker_id)
        return

    staging_root = settings.data_dir / "staging" / "evaluations" / spec.evaluation_run_id
    if staging_root.exists():
        shutil.rmtree(staging_root, ignore_errors=True)
    staging_root.mkdir(parents=True, exist_ok=True)
    report_path = staging_root / "report.jsonl"

    def cancel_check() -> bool:
        jobs.heartbeat(job_id, worker_id, settings.job_lease_seconds)
        return jobs.is_cancel_requested(job_id)

    def on_progress(payload_event: dict[str, Any]) -> None:
        jobs.heartbeat(job_id, worker_id, settings.job_lease_seconds)
        jobs.append_event(job_id, "PROGRESS", payload_event)

    evaluations.update_evaluation_run(spec.evaluation_run_id, status="RUNNING")
    jobs.update_job_status(job_id, "RUNNING", worker_id=worker_id, heartbeat=True)

    try:
        result = engine.run(
            spec=spec,
            data_dir=settings.data_dir,
            cancel_check=cancel_check,
            on_progress=on_progress,
        )
    except Exception as exc:  # noqa: BLE001
        logger.exception("Evaluation job %s failed", job_id)
        message = str(exc)[:1000]
        evaluations.update_evaluation_run(
            spec.evaluation_run_id,
            status="FAILED",
            failure_code="EVALUATION_EXCEPTION",
            failure_message=message,
            finished=True,
        )
        jobs.update_job_status(
            job_id,
            "FAILED",
            error_code="EVALUATION_EXCEPTION",
            error_message=message,
            worker_id=worker_id,
        )
        shutil.rmtree(staging_root, ignore_errors=True)
        return

    if result.cancelled or jobs.is_cancel_requested(job_id):
        evaluations.update_evaluation_run(spec.evaluation_run_id, status="CANCELLED", finished=True)
        jobs.update_job_status(job_id, "CANCELLED", worker_id=worker_id)
        shutil.rmtree(staging_root, ignore_errors=True)
        return

    jobs.update_job_status(job_id, "FINALIZING", worker_id=worker_id, heartbeat=True)
    evaluations.update_evaluation_run(spec.evaluation_run_id, status="FINALIZING")
    jobs.append_event(job_id, "LOG", {"message": "Writing evaluation report"})

    write_report_jsonl(report_path, result.rows)
    summary = build_summary(result.rows, notes=result.notes)
    checksum = hashlib.sha256(report_path.read_bytes()).hexdigest()
    size_bytes = report_path.stat().st_size

    durable_key = str(spec.output["reportKey"])
    artifacts.copy_file(report_path, durable_key)

    artifact = evaluations.register_evaluation_report(
        project_id=spec.project_id,
        evaluation_run_id=spec.evaluation_run_id,
        storage_key=durable_key,
        checksum_sha256=checksum,
        size_bytes=size_bytes,
        summary=summary,
    )

    jobs.append_event(
        job_id,
        "ARTIFACT_CREATED",
        {
            "artifactId": artifact["artifact_id"],
            "storageKey": durable_key,
            "sampleCount": summary["sampleCount"],
        },
    )
    jobs.append_metric(job_id, "sample_count", float(summary["sampleCount"]), step=None)
    jobs.append_metric(job_id, "base_latency_ms_avg", float(summary["baseLatencyMsAvg"]), step=None)
    jobs.append_metric(
        job_id, "adapter_latency_ms_avg", float(summary["adapterLatencyMsAvg"]), step=None
    )
    if summary["baseLossAvg"] is not None:
        jobs.append_metric(job_id, "base_loss_avg", float(summary["baseLossAvg"]), step=None)
    if summary["adapterLossAvg"] is not None:
        jobs.append_metric(job_id, "adapter_loss_avg", float(summary["adapterLossAvg"]), step=None)

    evaluations.update_evaluation_run(
        spec.evaluation_run_id,
        status="SUCCEEDED",
        summary=summary,
        report_artifact_id=artifact["artifact_id"],
        finished=True,
    )
    jobs.update_job_status(job_id, "SUCCEEDED", worker_id=worker_id)
    jobs.append_event(job_id, "LOG", {"message": "Evaluation succeeded"})
    shutil.rmtree(staging_root, ignore_errors=True)
