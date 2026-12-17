from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

TERMINAL_STATUSES = frozenset({"SUCCEEDED", "FAILED", "CANCELLED"})


@dataclass(frozen=True)
class JobRecord:
    id: str
    project_id: str
    kind: str
    status: str
    payload_json: dict[str, Any]
    schema_version: int
    attempt: int
    max_attempts: int
    worker_id: str | None
    cancel_requested_at: datetime | None
    lease_expires_at: datetime | None
    compute_target_id: str | None = None


def connect(database_url: str) -> psycopg.Connection:
    return psycopg.connect(database_url, row_factory=dict_row)


def fetch_job(conn: psycopg.Connection, job_id: str) -> JobRecord | None:
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT id, project_id, kind, status, payload_json, schema_version,
                   attempt, max_attempts, worker_id, cancel_requested_at, lease_expires_at,
                   compute_target_id
            FROM jobs
            WHERE id = %s
            """,
            (job_id,),
        )
        row = cur.fetchone()
    if row is None:
        return None
    return JobRecord(
        id=str(row["id"]),
        project_id=str(row["project_id"]),
        kind=str(row["kind"]),
        status=str(row["status"]),
        payload_json=dict(row["payload_json"] or {}),
        schema_version=int(row["schema_version"]),
        attempt=int(row["attempt"]),
        max_attempts=int(row["max_attempts"]),
        worker_id=row["worker_id"],
        cancel_requested_at=row["cancel_requested_at"],
        lease_expires_at=row["lease_expires_at"],
        compute_target_id=str(row["compute_target_id"]) if row.get("compute_target_id") else None,
    )


def is_remote_agent_target(conn: psycopg.Connection, compute_target_id: str | None) -> bool:
    if not compute_target_id:
        return False
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT provider_type
            FROM compute_targets
            WHERE id = %s
            """,
            (compute_target_id,),
        )
        row = cur.fetchone()
    if row is None:
        return False
    return str(row["provider_type"]) == "REMOTE_AGENT"


def claim_job(
    conn: psycopg.Connection,
    job_id: str,
    worker_id: str,
    lease_seconds: int,
) -> JobRecord | None:
    now = datetime.now(UTC)
    lease = now + timedelta(seconds=lease_seconds)
    with conn.cursor() as cur:
        cur.execute(
            """
            UPDATE jobs
            SET status = CASE
                    WHEN status = 'QUEUED' THEN 'PREPARING'
                    WHEN status = 'CANCEL_REQUESTED' THEN 'CANCEL_REQUESTED'
                    ELSE status
                END,
                worker_id = %s,
                attempt = attempt + 1,
                heartbeat_at = %s,
                lease_expires_at = %s,
                started_at = COALESCE(started_at, %s),
                updated_at = %s
            WHERE id = %s
              AND status IN ('QUEUED', 'PREPARING', 'RUNNING', 'CANCEL_REQUESTED')
              AND attempt < max_attempts
              AND (
                worker_id IS NULL
                OR worker_id = %s
                OR lease_expires_at IS NULL
                OR lease_expires_at < %s
              )
            RETURNING id, project_id, kind, status, payload_json, schema_version,
                      attempt, max_attempts, worker_id, cancel_requested_at, lease_expires_at,
                      compute_target_id
            """,
            (worker_id, now, lease, now, now, job_id, worker_id, now),
        )
        row = cur.fetchone()
    conn.commit()
    if row is None:
        return None
    return JobRecord(
        id=str(row["id"]),
        project_id=str(row["project_id"]),
        kind=str(row["kind"]),
        status=str(row["status"]),
        payload_json=dict(row["payload_json"] or {}),
        schema_version=int(row["schema_version"]),
        attempt=int(row["attempt"]),
        max_attempts=int(row["max_attempts"]),
        worker_id=row["worker_id"],
        cancel_requested_at=row["cancel_requested_at"],
        lease_expires_at=row["lease_expires_at"],
        compute_target_id=str(row["compute_target_id"]) if row.get("compute_target_id") else None,
    )


def _next_sequence(cur: Any, job_id: str) -> int:
    cur.execute("SELECT COALESCE(MAX(sequence), 0) AS max_seq FROM job_events WHERE job_id = %s", (job_id,))
    row = cur.fetchone()
    return int(row["max_seq"]) + 1


def append_event(
    conn: psycopg.Connection,
    job_id: str,
    event_type: str,
    payload: dict[str, Any],
) -> None:
    with conn.cursor() as cur:
        sequence = _next_sequence(cur, job_id)
        cur.execute(
            """
            INSERT INTO job_events (job_id, event_type, sequence, payload_json)
            VALUES (%s, %s, %s, %s)
            """,
            (job_id, event_type, sequence, Jsonb(payload)),
        )
    conn.commit()


def append_metric(
    conn: psycopg.Connection,
    job_id: str,
    metric_name: str,
    metric_value: float,
    step: int | None = None,
) -> None:
    with conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO job_metrics (job_id, step, metric_name, metric_value)
            VALUES (%s, %s, %s, %s)
            """,
            (job_id, step, metric_name, metric_value),
        )
        sequence = _next_sequence(cur, job_id)
        cur.execute(
            """
            INSERT INTO job_events (job_id, event_type, sequence, payload_json)
            VALUES (%s, 'METRIC', %s, %s)
            """,
            (
                job_id,
                sequence,
                Jsonb({"metricName": metric_name, "metricValue": metric_value, "step": step}),
            ),
        )
    conn.commit()


def update_job_status(
    conn: psycopg.Connection,
    job_id: str,
    status: str,
    *,
    error_code: str | None = None,
    error_message: str | None = None,
    heartbeat: bool = False,
    lease_seconds: int = 30,
    worker_id: str | None = None,
) -> None:
    now = datetime.now(UTC)
    finished = status in TERMINAL_STATUSES
    lease = now + timedelta(seconds=lease_seconds) if not finished else None
    with conn.cursor() as cur:
        cur.execute(
            """
            UPDATE jobs
            SET status = %s,
                error_code = COALESCE(%s, error_code),
                error_message = COALESCE(%s, error_message),
                heartbeat_at = CASE WHEN %s THEN %s ELSE heartbeat_at END,
                lease_expires_at = CASE WHEN %s THEN NULL ELSE COALESCE(%s, lease_expires_at) END,
                worker_id = COALESCE(%s, worker_id),
                finished_at = CASE WHEN %s THEN %s ELSE finished_at END,
                updated_at = %s
            WHERE id = %s
            """,
            (
                status,
                error_code,
                error_message,
                heartbeat,
                now,
                finished,
                lease,
                worker_id,
                finished,
                now if finished else None,
                now,
                job_id,
            ),
        )
        sequence = _next_sequence(cur, job_id)
        cur.execute(
            """
            INSERT INTO job_events (job_id, event_type, sequence, payload_json)
            VALUES (%s, 'STATE_CHANGED', %s, %s)
            """,
            (job_id, sequence, Jsonb({"status": status, "errorCode": error_code, "errorMessage": error_message})),
        )
    conn.commit()


def is_cancel_requested(conn: psycopg.Connection, job_id: str) -> bool:
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT cancel_requested_at, status
            FROM jobs
            WHERE id = %s
            """,
            (job_id,),
        )
        row = cur.fetchone()
    if row is None:
        return False
    return row["cancel_requested_at"] is not None or row["status"] == "CANCEL_REQUESTED"


def heartbeat(conn: psycopg.Connection, job_id: str, worker_id: str, lease_seconds: int) -> None:
    now = datetime.now(UTC)
    lease = now + timedelta(seconds=lease_seconds)
    with conn.cursor() as cur:
        cur.execute(
            """
            UPDATE jobs
            SET heartbeat_at = %s,
                lease_expires_at = %s,
                worker_id = %s,
                updated_at = %s
            WHERE id = %s AND worker_id = %s AND status NOT IN ('SUCCEEDED', 'FAILED', 'CANCELLED')
            """,
            (now, lease, worker_id, now, job_id, worker_id),
        )
    conn.commit()


def update_evaluation_run(
    conn: psycopg.Connection,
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
    now = datetime.now(UTC)
    with conn.cursor() as cur:
        cur.execute(
            """
            UPDATE evaluation_runs
            SET status = %s,
                summary_json = COALESCE(%s, summary_json),
                report_artifact_id = COALESCE(%s, report_artifact_id),
                failure_code = COALESCE(%s, failure_code),
                failure_message = COALESCE(%s, failure_message),
                started_at = CASE WHEN %s THEN COALESCE(started_at, %s) ELSE started_at END,
                finished_at = CASE WHEN %s THEN %s ELSE finished_at END,
                updated_at = %s
            WHERE id = %s
            """,
            (
                status,
                Jsonb(summary) if summary is not None else None,
                report_artifact_id,
                failure_code,
                failure_message,
                started,
                now,
                finished,
                now if finished else None,
                now,
                evaluation_run_id,
            ),
        )
    conn.commit()


def register_evaluation_report(
    conn: psycopg.Connection,
    *,
    project_id: str,
    evaluation_run_id: str,
    storage_key: str,
    checksum_sha256: str,
    size_bytes: int,
    summary: dict[str, Any],
) -> dict[str, Any]:
    import uuid

    now = datetime.now(UTC)
    artifact_id = str(uuid.uuid4())
    with conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO artifacts (
                id, project_id, owner_type, owner_id, kind, storage_key, filename,
                content_type, format, checksum_sha256, size_bytes, created_at
            )
            VALUES (
                %s, %s, 'EVALUATION_RUN', %s, 'EVALUATION_REPORT', %s, 'report.jsonl',
                'application/x-ndjson', 'jsonl', %s, %s, %s
            )
            """,
            (artifact_id, project_id, evaluation_run_id, storage_key, checksum_sha256, size_bytes, now),
        )
        cur.execute(
            """
            UPDATE evaluation_runs
            SET summary_json = %s,
                report_artifact_id = %s,
                updated_at = %s
            WHERE id = %s
            """,
            (Jsonb(summary), artifact_id, now, evaluation_run_id),
        )
    conn.commit()
    return {"artifact_id": artifact_id}


def update_training_run(
    conn: psycopg.Connection,
    training_run_id: str,
    *,
    status: str,
    environment: dict[str, Any] | None = None,
    failure_code: str | None = None,
    failure_message: str | None = None,
    started: bool = False,
    finished: bool = False,
) -> None:
    now = datetime.now(UTC)
    with conn.cursor() as cur:
        cur.execute(
            """
            UPDATE training_runs
            SET status = %s,
                environment_json = COALESCE(%s, environment_json),
                failure_code = COALESCE(%s, failure_code),
                failure_message = COALESCE(%s, failure_message),
                started_at = CASE WHEN %s THEN COALESCE(started_at, %s) ELSE started_at END,
                finished_at = CASE WHEN %s THEN %s ELSE finished_at END,
                updated_at = %s
            WHERE id = %s
            """,
            (
                status,
                Jsonb(environment) if environment is not None else None,
                failure_code,
                failure_message,
                started,
                now,
                finished,
                now if finished else None,
                now,
                training_run_id,
            ),
        )
    conn.commit()


def register_adapter_version(
    conn: psycopg.Connection,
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
    """Register Adapter + AdapterVersion and move artifacts into the durable storage key."""
    import shutil
    import uuid
    from pathlib import Path

    staging_adapter_dir = Path(staging_adapter_dir)
    data_dir = Path(data_dir)
    now = datetime.now(UTC)

    with conn.cursor() as cur:
        # Idempotency: one ready adapter version per training run.
        cur.execute(
            """
            SELECT id, adapter_id, version_number, total_bytes, status
            FROM adapter_versions
            WHERE training_run_id = %s
            LIMIT 1
            """,
            (training_run_id,),
        )
        existing = cur.fetchone()
        if existing is not None:
            return {
                "adapter_id": str(existing["adapter_id"]),
                "adapter_version_id": str(existing["id"]),
                "version_number": int(existing["version_number"]),
                "total_bytes": int(existing["total_bytes"]),
            }

        cur.execute(
            """
            SELECT id FROM adapters
            WHERE project_id = %s AND lower(name) = lower(%s)
            LIMIT 1
            """,
            (project_id, adapter_name),
        )
        adapter_row = cur.fetchone()
        if adapter_row is None:
            adapter_id = str(uuid.uuid4())
            cur.execute(
                """
                INSERT INTO adapters (id, project_id, name, description, base_model_id, created_at, updated_at)
                VALUES (%s, %s, %s, NULL, %s, %s, %s)
                """,
                (adapter_id, project_id, adapter_name, base_model_id, now, now),
            )
        else:
            adapter_id = str(adapter_row["id"])
            cur.execute(
                """
                UPDATE adapters SET updated_at = %s, base_model_id = %s WHERE id = %s
                """,
                (now, base_model_id, adapter_id),
            )

        cur.execute(
            """
            SELECT COALESCE(MAX(version_number), 0) AS max_version
            FROM adapter_versions
            WHERE adapter_id = %s
            """,
            (adapter_id,),
        )
        version_number = int(cur.fetchone()["max_version"]) + 1
        adapter_version_id = str(uuid.uuid4())
        root_key = (
            f"projects/{project_id}/adapters/{adapter_id}/versions/{adapter_version_id}/adapter"
        )
        dest_dir = data_dir / root_key
        dest_dir.parent.mkdir(parents=True, exist_ok=True)
        if dest_dir.exists():
            shutil.rmtree(dest_dir)
        shutil.copytree(staging_adapter_dir, dest_dir)

        artifact_manifest = {
            "files": artifact_files,
            "rootStorageKey": root_key,
        }

        cur.execute(
            """
            INSERT INTO adapter_versions (
                id, adapter_id, version_number, training_run_id, base_model_id, peft_type,
                adapter_config_json, training_manifest_json, artifact_manifest_json,
                status, total_bytes, created_at
            )
            VALUES (%s, %s, %s, %s, %s, 'LORA', %s, %s, %s, 'READY', %s, %s)
            """,
            (
                adapter_version_id,
                adapter_id,
                version_number,
                training_run_id,
                base_model_id,
                Jsonb(peft_config),
                Jsonb(training_manifest),
                Jsonb(artifact_manifest),
                total_bytes,
                now,
            ),
        )

        for item in artifact_files:
            relative = str(item["relativePath"])
            storage_key = f"{root_key}/{relative}"
            file_path = dest_dir / relative
            cur.execute(
                """
                INSERT INTO artifacts (
                    id, project_id, owner_type, owner_id, kind, storage_key, filename,
                    content_type, format, checksum_sha256, size_bytes, created_at
                )
                VALUES (%s, %s, 'ADAPTER_VERSION', %s, 'ADAPTER_FILE', %s, %s, NULL, NULL, %s, %s, %s)
                """,
                (
                    str(uuid.uuid4()),
                    project_id,
                    adapter_version_id,
                    storage_key,
                    Path(relative).name,
                    item["checksumSha256"],
                    int(item["sizeBytes"]),
                    now,
                ),
            )
            if not file_path.exists():
                raise FileNotFoundError(f"Expected adapter file missing after copy: {file_path}")

    conn.commit()
    return {
        "adapter_id": adapter_id,
        "adapter_version_id": adapter_version_id,
        "version_number": version_number,
        "total_bytes": total_bytes,
    }
