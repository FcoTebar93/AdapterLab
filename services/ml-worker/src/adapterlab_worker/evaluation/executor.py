from __future__ import annotations

import hashlib
import logging
import shutil
from pathlib import Path
from typing import Any

import psycopg

from adapterlab_worker.contracts import EvaluationJobSpec
from adapterlab_worker.db import (
    append_event,
    append_metric,
    heartbeat,
    is_cancel_requested,
    register_evaluation_report,
    update_evaluation_run,
    update_job_status,
)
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
) -> None:
    spec = EvaluationJobSpec.model_validate(payload)
    engine = EvaluationEngine()

    update_evaluation_run(conn, spec.evaluation_run_id, status="PREPARING", started=True)
    update_job_status(conn, job_id, "PREPARING", worker_id=worker_id, heartbeat=True)
    append_event(conn, job_id, "LOG", {"message": "Evaluation preflight started"})

    ok, message, error_code = engine.validate(spec, data_dir=settings.data_dir)
    if not ok:
        failure_code = error_code or "PREFLIGHT_FAILED"
        failure_message = message or "Evaluation preflight failed"
        update_evaluation_run(
            conn,
            spec.evaluation_run_id,
            status="FAILED",
            failure_code=failure_code,
            failure_message=failure_message,
            finished=True,
        )
        update_job_status(
            conn,
            job_id,
            "FAILED",
            error_code=failure_code,
            error_message=failure_message,
            worker_id=worker_id,
        )
        return

    if is_cancel_requested(conn, job_id):
        update_evaluation_run(conn, spec.evaluation_run_id, status="CANCELLED", finished=True)
        update_job_status(conn, job_id, "CANCELLED", worker_id=worker_id)
        return

    staging_root = settings.data_dir / "staging" / "evaluations" / spec.evaluation_run_id
    if staging_root.exists():
        shutil.rmtree(staging_root, ignore_errors=True)
    staging_root.mkdir(parents=True, exist_ok=True)
    report_path = staging_root / "report.jsonl"

    def cancel_check() -> bool:
        heartbeat(conn, job_id, worker_id, settings.job_lease_seconds)
        return is_cancel_requested(conn, job_id)

    def on_progress(payload_event: dict[str, Any]) -> None:
        heartbeat(conn, job_id, worker_id, settings.job_lease_seconds)
        append_event(conn, job_id, "PROGRESS", payload_event)

    update_evaluation_run(conn, spec.evaluation_run_id, status="RUNNING")
    update_job_status(conn, job_id, "RUNNING", worker_id=worker_id, heartbeat=True)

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
        update_evaluation_run(
            conn,
            spec.evaluation_run_id,
            status="FAILED",
            failure_code="EVALUATION_EXCEPTION",
            failure_message=message,
            finished=True,
        )
        update_job_status(
            conn,
            job_id,
            "FAILED",
            error_code="EVALUATION_EXCEPTION",
            error_message=message,
            worker_id=worker_id,
        )
        shutil.rmtree(staging_root, ignore_errors=True)
        return

    if result.cancelled or is_cancel_requested(conn, job_id):
        update_evaluation_run(conn, spec.evaluation_run_id, status="CANCELLED", finished=True)
        update_job_status(conn, job_id, "CANCELLED", worker_id=worker_id)
        shutil.rmtree(staging_root, ignore_errors=True)
        return

    update_job_status(conn, job_id, "FINALIZING", worker_id=worker_id, heartbeat=True)
    update_evaluation_run(conn, spec.evaluation_run_id, status="FINALIZING")
    append_event(conn, job_id, "LOG", {"message": "Writing evaluation report"})

    write_report_jsonl(report_path, result.rows)
    summary = build_summary(result.rows, notes=result.notes)
    checksum = hashlib.sha256(report_path.read_bytes()).hexdigest()
    size_bytes = report_path.stat().st_size

    durable_key = str(spec.output["reportKey"])
    durable_path = Path(settings.data_dir) / durable_key
    durable_path.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(report_path, durable_path)

    artifact = register_evaluation_report(
        conn,
        project_id=spec.project_id,
        evaluation_run_id=spec.evaluation_run_id,
        storage_key=durable_key,
        checksum_sha256=checksum,
        size_bytes=size_bytes,
        summary=summary,
    )

    append_event(
        conn,
        job_id,
        "ARTIFACT_CREATED",
        {
            "artifactId": artifact["artifact_id"],
            "storageKey": durable_key,
            "sampleCount": summary["sampleCount"],
        },
    )
    append_metric(conn, job_id, "sample_count", float(summary["sampleCount"]), step=None)
    append_metric(conn, job_id, "base_latency_ms_avg", float(summary["baseLatencyMsAvg"]), step=None)
    append_metric(
        conn, job_id, "adapter_latency_ms_avg", float(summary["adapterLatencyMsAvg"]), step=None
    )
    if summary["baseLossAvg"] is not None:
        append_metric(conn, job_id, "base_loss_avg", float(summary["baseLossAvg"]), step=None)
    if summary["adapterLossAvg"] is not None:
        append_metric(conn, job_id, "adapter_loss_avg", float(summary["adapterLossAvg"]), step=None)

    update_evaluation_run(
        conn,
        spec.evaluation_run_id,
        status="SUCCEEDED",
        summary=summary,
        report_artifact_id=artifact["artifact_id"],
        finished=True,
    )
    update_job_status(conn, job_id, "SUCCEEDED", worker_id=worker_id)
    append_event(conn, job_id, "LOG", {"message": "Evaluation succeeded"})
    shutil.rmtree(staging_root, ignore_errors=True)
